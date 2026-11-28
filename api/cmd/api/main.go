package main

import (
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/pressly/goose/v3"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/datatypes"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

type User struct {
	ID string `gorm:"primaryKey;type:uuid" json:"id"`
	Login string `gorm:"uniqueIndex;not null" json:"login"`
	FullName string `gorm:"not null" json:"full_name"`
	PasswordHash string `gorm:"not null" json:"-"`
	Role string `gorm:"not null" json:"role"`
	Active bool `gorm:"not null;default:true" json:"active"`
	CreatedAt time.Time `json:"created_at"`
}
func (User) TableName() string { return "users" }

type Animal struct {
	ID string `gorm:"primaryKey;type:uuid" json:"id"`
	Sex string `json:"sex"`; BirthDate *time.Time `json:"birth_date"`; BreedID *string `json:"-"`; Name *string `json:"name"`
	Origin string `json:"origin"`; OriginCountry *string `json:"origin_country"`; ForeignID *string `json:"foreign_id"`; ArrivalDate *time.Time `json:"arrival_date"`
	DamID *string `json:"dam_id"`; SireBullID *string `json:"sire_bull_id"`; Status string `json:"status"`; CreatedFrom string `json:"created_from"`
	CreatedAt time.Time `json:"created_at"`; UpdatedAt time.Time `json:"updated_at"`
}
func (Animal) TableName() string { return "animals" }

type Identifier struct { ID string `gorm:"primaryKey;type:uuid"`; AnimalID string `gorm:"type:uuid;index"`; Kind string; Value string; ValidFrom *time.Time; ValidTo *time.Time; Note *string }
func (Identifier) TableName() string { return "animal_identifiers" }
type AnimalState struct { AnimalID string `gorm:"primaryKey;type:uuid"`; GroupID *string; Phys string; LactationNo int; DIM *int; ReproDays *int; LastMilkKG *float64; TreatmentUntil *time.Time; MilkWithholdUntil *time.Time; MilkWithholdDrug *string; MilkWithholdDiagnosis *string; MilkWithholdTreatmentID *string; OnTreatment bool; UpdatedAt time.Time }
func (AnimalState) TableName() string { return "animal_state" }
type Group struct { ID string `gorm:"primaryKey;type:uuid"`; Name string; Kind string; Sort int }
func (Group) TableName() string { return "groups" }
type Event struct { ID string `gorm:"primaryKey;type:uuid"`; AnimalID string `gorm:"type:uuid;index"`; Type string `gorm:"index"`; EventDate time.Time `gorm:"index"`; CreatedAt time.Time; CreatedBy string `gorm:"type:uuid"`; Source string; BatchID *string `gorm:"column:import_batch_id;type:uuid"`; SourceSheet *string; SourceRow *int; Raw datatypes.JSON; Payload datatypes.JSON; MatchConfidence string; DeletedAt gorm.DeletedAt `gorm:"index"` }
func (Event) TableName() string { return "animal_events" }
type Audit struct { ID string `gorm:"primaryKey;type:uuid"`; UserID *string `gorm:"type:uuid"`; At time.Time `gorm:"index"`; Entity string; EntityID string; AnimalID *string `gorm:"type:uuid;index"`; Action string; Summary string; Before datatypes.JSON; After datatypes.JSON }
func (Audit) TableName() string { return "audit_log" }
type PublicLink struct { ID string `gorm:"primaryKey;type:uuid"`; AnimalID string `gorm:"type:uuid;index"`; TokenHash string `gorm:"uniqueIndex"`; TokenCiphertext []byte; CreatedBy string `gorm:"type:uuid"`; CreatedAt time.Time; RevokedAt *time.Time }
func (PublicLink) TableName() string { return "public_links" }
type ImportBatch struct { ID string `gorm:"primaryKey;type:uuid"`; FileName string; FileSHA256 string `gorm:"uniqueIndex"`; Status string; StartedAt time.Time; FinishedAt *time.Time; UserID *string `gorm:"type:uuid"`; Stats datatypes.JSON; Error *string }
func (ImportBatch) TableName() string { return "import_batches" }

var permissions = map[string][]string{
	"zootech": {"registry:write","repro:read","repro:write","calvings:write","milk:write","vet:read","vet:withhold","movements:write","disposal:read","imports:read","imports:write"},
	"vet": {"repro:read","vet:read","vet:write","vet:withhold","disposal:read","imports:read","imports:write"},
	"operator": {"calvings:write","vet:withhold","movements:write"},
	"manager": {"repro:read","vet:read","vet:withhold","disposal:read","disposal:write","imports:read","users:write","audit:read"},
	"admin": {"registry:write","repro:read","repro:write","calvings:write","milk:write","vet:read","vet:write","vet:withhold","movements:write","disposal:read","disposal:write","imports:read","imports:write","users:write","audit:read"},
}

type Claims struct { UserID string `json:"uid"`; Role string `json:"role"`; jwt.RegisteredClaims }
var database *gorm.DB
var jwtSecret []byte
var asOfDate string
var logger = slog.New(slog.NewJSONHandler(os.Stdout, nil))
var rateMu sync.Mutex
var rateWindows = map[string]rateWindow{}
type rateWindow struct { Started time.Time; Count int }

//go:embed openapi.json
var openAPISpec []byte

//go:embed swagger.html
var swaggerPage []byte

func main() {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" { logger.Error("DATABASE_URL is required"); os.Exit(1) }
	secret := os.Getenv("JWT_SECRET")
	if len(secret) < 32 { logger.Error("JWT_SECRET must contain at least 32 characters"); os.Exit(1) }
	jwtSecret = []byte(secret)
	var err error
	database, err = gorm.Open(postgres.Open(dsn), &gorm.Config{TranslateError:true})
	if err != nil { logger.Error("database connection failed", "error", err); os.Exit(1) }
	sqlDB, err := database.DB(); if err != nil { logger.Error("database initialization failed", "error", err); os.Exit(1) }
	sqlDB.SetMaxOpenConns(envInt("DB_MAX_OPEN", 20)); sqlDB.SetMaxIdleConns(envInt("DB_MAX_IDLE", 5)); sqlDB.SetConnMaxLifetime(30*time.Minute)
	if os.Getenv("RUN_MIGRATIONS") == "1" {
		if err = goose.SetDialect("postgres"); err == nil { err = goose.Up(sqlDB, "migrations") }
		if err != nil { logger.Error("migration failed", "error", err); os.Exit(1) }
	}
	asOfDate = strings.TrimSpace(os.Getenv("AS_OF_DATE"))
	if asOfDate != "" { if _,err:=time.Parse("2006-01-02",asOfDate);err!=nil { logger.Error("AS_OF_DATE must use YYYY-MM-DD"); os.Exit(1) } }
	if asOfDate == "" { var latest *time.Time; database.Raw("SELECT max(event_date) FROM animal_events WHERE deleted_at IS NULL").Scan(&latest); if latest != nil && !latest.IsZero() { asOfDate = latest.Format("2006-01-02") } else { loc,err:=time.LoadLocation("Asia/Qyzylorda"); if err!=nil { loc=time.UTC }; asOfDate = time.Now().In(loc).Format("2006-01-02") } }
	if err:=configureRules();err!=nil{logger.Error("rules configuration invalid","error",err);os.Exit(1)}
	startPredictionWorker()
	r := gin.New(); r.Use(requestID(), gin.Recovery(), accessLog())
	r.GET("/api/v1/health", func(c *gin.Context) { c.JSON(200, gin.H{"ok":true,"mode":"api","as_of":asOfDate}) })
	registerRoutes(r)
	if webDir := os.Getenv("WEB_DIST"); webDir != "" { r.Static("/assets", webDir+"/assets"); r.StaticFile("/favicon.svg",webDir+"/favicon.svg"); r.StaticFile("/", webDir+"/index.html") }
	addr := ":"+env("PORT","8080")
	server := &http.Server{Addr:addr, Handler:r, ReadHeaderTimeout:5*time.Second, ReadTimeout:30*time.Second, WriteTimeout:60*time.Second, IdleTimeout:90*time.Second, MaxHeaderBytes:1<<20}
	logger.Info("BoviID API listening", "addr", addr)
	if err := server.ListenAndServe(); err != nil && !errors.Is(err,http.ErrServerClosed) { logger.Error("server stopped", "error",err); os.Exit(1) }
}

func env(k, fallback string) string { if v:=strings.TrimSpace(os.Getenv(k)); v!="" { return v }; return fallback }
func envInt(k string, fallback int) int { v,e:=strconv.Atoi(os.Getenv(k)); if e!=nil || v<1 { return fallback }; return v }
func requestID() gin.HandlerFunc { return func(c *gin.Context) { id:=c.GetHeader("X-Request-ID"); if id=="" { id=uuid.NewString() }; c.Header("X-Request-ID",id); c.Set("request_id",id); c.Next() } }
func accessLog() gin.HandlerFunc { return func(c *gin.Context) { start:=time.Now(); c.Next(); logger.Info("http request","request_id",c.GetString("request_id"),"method",c.Request.Method,"path",c.Request.URL.Path,"status",c.Writer.Status(),"duration_ms",time.Since(start).Milliseconds()) } }
func rateLimit(scope string, max int, period time.Duration) gin.HandlerFunc { return func(c *gin.Context) { key:=scope+"/"+c.ClientIP(); now:=time.Now(); rateMu.Lock(); w,ok:=rateWindows[key]; if !ok||now.Sub(w.Started)>=period { w=rateWindow{Started:now} }; w.Count++; rateWindows[key]=w; blocked:=w.Count>max; if len(rateWindows)>4096 { for k,v:=range rateWindows { if now.Sub(v.Started)>=period { delete(rateWindows,k) } }; if len(rateWindows)>4096 { delete(rateWindows,key); blocked=true } }; rateMu.Unlock(); if blocked { c.Header("Retry-After",strconv.Itoa(int(period.Seconds()))); fail(c,429,"rate_limited","Слишком много запросов. Попробуйте позже"); return }; c.Next() } }

func fail(c *gin.Context, status int, code, message string, details ...map[string]string) { body:=gin.H{"code":code,"message":message}; if len(details)>0 && len(details[0])>0 { body["details"]=details[0] }; c.AbortWithStatusJSON(status,body) }
func current(c *gin.Context) (User,bool) { v,ok:=c.Get("user"); if !ok { fail(c,401,"unauthorized","Войдите в систему"); return User{},false }; u,ok:=v.(User); return u,ok }
func auth() gin.HandlerFunc { return func(c *gin.Context) { raw,e:=c.Cookie("boviid_sid"); if e!=nil || raw=="" { fail(c,401,"unauthorized","Войдите в систему"); return }; claims:=&Claims{}; token,e:=jwt.ParseWithClaims(raw,claims,func(t *jwt.Token)(any,error){ if t.Method.Alg()!=jwt.SigningMethodHS256.Alg() { return nil,fmt.Errorf("invalid signing algorithm") }; return jwtSecret,nil },jwt.WithIssuer("boviid"),jwt.WithAudience("boviid-web")); if e!=nil || !token.Valid { fail(c,401,"unauthorized","Сессия недействительна. Войдите снова"); return }; var u User; if err:=database.Where("id = ? AND active = true",claims.UserID).First(&u).Error; err!=nil { fail(c,401,"unauthorized","Войдите в систему"); return }; c.Set("user",u); c.Next() } }
func require(p string) gin.HandlerFunc { return func(c *gin.Context) { u,ok:=current(c); if !ok{return}; for _,v:=range permissions[u.Role] { if v==p { c.Next(); return } }; fail(c,403,"forbidden","Недостаточно прав для этого действия") } }
func userDTO(u User) gin.H { return gin.H{"id":u.ID,"login":u.Login,"full_name":u.FullName,"role":u.Role,"active":u.Active} }
func meDTO(u User) gin.H { return gin.H{"user":userDTO(u),"permissions":permissions[u.Role],"as_of_date":asOfDate} }

func registerRoutes(r *gin.Engine) {
	r.GET("/api/openapi.json", func(c *gin.Context) { c.Data(http.StatusOK, "application/json; charset=utf-8", openAPISpec) })
	r.GET("/api/docs/swagger.json", func(c *gin.Context) { c.Data(http.StatusOK, "application/json; charset=utf-8", openAPISpec) })
	r.GET("/api/docs", func(c *gin.Context) { c.Redirect(http.StatusMovedPermanently, "/api/docs/") })
	r.GET("/api/docs/", func(c *gin.Context) { c.Data(http.StatusOK, "text/html; charset=utf-8", swaggerPage) })
	api:=r.Group("/api/v1")
	api.POST("/auth/login", rateLimit("login",10,time.Minute), login); api.POST("/auth/logout", func(c *gin.Context){ c.SetSameSite(http.SameSiteLaxMode); c.SetCookie("boviid_sid","",-1,"/","",secureCookie(),true); c.JSON(200,gin.H{"ok":true}) })
	api.GET("/auth/demo-accounts", demoAccounts)
	secured:=api.Group(""); secured.Use(auth()); secured.GET("/auth/me",func(c *gin.Context){u,ok:=current(c);if ok{c.JSON(200,meDTO(u))}})
	secured.GET("/search", search); secured.GET("/animals", listAnimals); secured.GET("/animals/:id", animalDetail)
	secured.GET("/animals/:id/timeline", timeline); secured.GET("/animals/:id/lactations", lactations); secured.GET("/animals/:id/reproduction", require("repro:read"), reproduction)
	secured.GET("/animals/:id/predictions", require("repro:read"), animalPredictions)
	secured.POST("/predict/insemination", require("repro:read"), predictInsemination)
	secured.GET("/herd/predictions", require("disposal:read"), herdPredictions)
	secured.GET("/ml/models", mlModels)
	secured.POST("/ml/recompute", require("imports:write"), recomputeNow)
	secured.GET("/animals/:id/calvings", eventList("calving")); secured.GET("/animals/:id/health", require("vet:read"), health); secured.GET("/animals/:id/movements", eventList("movement"))
	secured.GET("/animals/:id/offspring", offspring); secured.GET("/animals/:id/changelog", animalChanges); secured.GET("/animals/:id/certificate", certificate)
	secured.POST("/animals/:id/public-link", createPublicLink); secured.DELETE("/animals/:id/public-link", revokePublicLink); api.GET("/public/verify/:token", rateLimit("public-verify",30,time.Minute), publicVerify)
	for _, spec:=range []struct{path,typ,permission string}{{"inseminations","insemination","repro:write"},{"pregnancy-checks","pregnancy_check","repro:write"},{"calvings","calving","calvings:write"},{"treatments","treatment","vet:write"},{"vet-procedures","vet_procedure","vet:write"},{"movements","movement","movements:write"},{"disposal","disposal","disposal:write"}} { secured.POST("/animals/:id/"+spec.path, require(spec.permission), createEvent(spec.typ)) }
	secured.DELETE("/events/:id", deleteEvent); secured.POST("/vet-procedures/bulk", require("vet:write"), bulkProcedure)
	secured.GET("/herd/summary", herdSummary); secured.GET("/herd/gaps", herdGaps); secured.GET("/today", integratedToday); secured.GET("/signals", signalProposals); secured.GET("/dictionaries", dictionaries)
	api.GET("/public/overview", rateLimit("public-overview",60,time.Minute), publicOverview)
	secured.GET("/imports", require("imports:read"), importsList); secured.GET("/imports/:id", require("imports:read"), importDetail); secured.POST("/imports", require("imports:write"), uploadImport)
	secured.GET("/import-issues/counts", require("imports:read"), issueCounts); secured.GET("/import-issues", require("imports:read"), issuesList); secured.POST("/import-issues/:id/resolve", require("imports:write"), resolveIssue)
	secured.GET("/users", require("users:write"), usersList); secured.PATCH("/users/:id", require("users:write"), updateUser); secured.GET("/audit", require("audit:read"), auditList)
	r.NoRoute(func(c *gin.Context) { if strings.HasPrefix(c.Request.URL.Path,"/api/") { fail(c,404,"not_found","Нет такого адреса API"); return }; if webDir:=os.Getenv("WEB_DIST");webDir!="" { c.File(webDir+"/index.html"); return }; fail(c,404,"not_found","Страница не найдена") })
}

func secureCookie() bool { return strings.EqualFold(os.Getenv("COOKIE_SECURE"),"true") }
func login(c *gin.Context) {
	var in struct{ Login string `json:"login"`; Password string `json:"password"` }
	if c.ShouldBindJSON(&in)!=nil || strings.TrimSpace(in.Login)=="" || in.Password=="" { fail(c,422,"validation","Введите логин и пароль"); return }
	var u User
	if database.Where("login = ? AND active = true",strings.TrimSpace(in.Login)).First(&u).Error!=nil || bcrypt.CompareHashAndPassword([]byte(u.PasswordHash),[]byte(in.Password))!=nil { fail(c,401,"invalid_credentials","Неверный логин или пароль"); return }
	exp:=time.Now().Add(12*time.Hour)
	t:=jwt.NewWithClaims(jwt.SigningMethodHS256,Claims{UserID:u.ID,Role:u.Role,RegisteredClaims:jwt.RegisteredClaims{Issuer:"boviid",Audience:[]string{"boviid-web"},Subject:u.ID,IssuedAt:jwt.NewNumericDate(time.Now()),ExpiresAt:jwt.NewNumericDate(exp)}})
	token,err:=t.SignedString(jwtSecret); if err!=nil { fail(c,500,"internal","Не удалось создать сессию"); return }
	c.SetSameSite(http.SameSiteLaxMode); c.SetCookie("boviid_sid",token,12*60*60,"/","",secureCookie(),true); c.JSON(200,meDTO(u))
}

func parsePage(c *gin.Context)(int,int){ limit,_:=strconv.Atoi(c.DefaultQuery("limit","50")); offset,_:=strconv.Atoi(c.DefaultQuery("offset","0")); if limit<1{limit=50}; if limit>200{limit=200}; if offset<0{offset=0}; return limit,offset }
func asDate(t *time.Time) any { if t==nil{return nil}; return t.Format("2006-01-02") }
func localToday() time.Time { loc,err:=time.LoadLocation("Asia/Qyzylorda");if err!=nil{loc=time.UTC};now:=time.Now().In(loc);return time.Date(now.Year(),now.Month(),now.Day(),0,0,0,0,loc) }
func businessDate() time.Time { if t,err:=time.Parse("2006-01-02",asOfDate);err==nil{return t};return time.Now() }
func activeIdentifier(animalID,kind string, at time.Time) (string,bool) { var v string; err:=database.Model(&Identifier{}).Select("value").Where("animal_id = ? AND kind = ? AND valid_from <= ? AND (valid_to IS NULL OR valid_to >= ?)",animalID,kind,at,at).Order("valid_from DESC").Limit(1).Scan(&v).Error; return v,err==nil&&v!="" }
func stateFor(id string) AnimalState { var s AnimalState; if database.Where("animal_id = ?",id).First(&s).Error!=nil{s.AnimalID=id;s.Phys="young"};return s }
func groupName(id *string) any { if id==nil{return nil}; var n string; if database.Model(&Group{}).Select("name").Where("id = ?",*id).Scan(&n).Error!=nil||n==""{return nil};return n }
func listItem(a Animal) gin.H { s:=stateFor(a.ID); inv,_:=activeIdentifier(a.ID,"inventory",businessDate()); inzh,_:=activeIdentifier(a.ID,"inzh",businessDate()); var invNum any; if n,e:=strconv.Atoi(inv);e==nil{invNum=n}; var breed any; if a.BreedID!=nil{ var b string; database.Table("breeds").Select("name").Where("id = ?",*a.BreedID).Scan(&b);if b!=""{breed=b} }; var gaps int64; database.Table("animal_gaps").Where("animal_id = ?",a.ID).Count(&gaps); var alarms int64; database.Model(&Event{}).Where("animal_id = ? AND type = 'vet_procedure' AND payload->>'result' = 'positive' AND payload->>'code' = 'leukosis' AND deleted_at IS NULL",a.ID).Count(&alarms);onTreatment:=s.TreatmentUntil!=nil&&!s.TreatmentUntil.Before(businessDate())
	return gin.H{"id":a.ID,"inv":invNum,"inzh":nilIfEmpty(inzh),"name":a.Name,"sex":a.Sex,"birth_date":asDate(a.BirthDate),"breed":breed,"group":groupName(s.GroupID),"status":a.Status,"phys":s.Phys,"repro_days":s.ReproDays,"lactation_no":s.LactationNo,"dim":s.DIM,"last_milk_kg":s.LastMilkKG,"milk_withhold_until":asDate(s.MilkWithholdUntil),"gaps_count":gaps,"has_alarm":alarms>0,"on_treatment":onTreatment}
}
func nilIfEmpty(v string) any { if v==""{return nil};return v }
func listAnimals(c *gin.Context) {
	status := c.DefaultQuery("status", "in_herd")
	where := []string{}
	args := []any{}
	if status == "in_herd" { where = append(where, "a.status = ?"); args = append(args, "in_herd") } else if status == "disposed" { where = append(where, "a.status <> ?"); args = append(args, "in_herd") } else if status != "all" { where = append(where, "a.status = ?"); args = append(args, status) }
	if v:=c.Query("sex"); v!="" { where=append(where,"a.sex = ?"); args=append(args,v) }
	if v:=c.Query("group"); v!="" { where=append(where,"g.name = ?"); args=append(args,v) }
	if c.Query("milk_withhold")=="1" { where=append(where,"s.milk_withhold_until >= ?"); args=append(args,asOfDate) }
	if c.Query("gaps")=="1" { where=append(where,"EXISTS (SELECT 1 FROM animal_gaps ag WHERE ag.animal_id=a.id)") }
	if v:=c.Query("gap");v!="" { where=append(where,"EXISTS (SELECT 1 FROM animal_gaps ag WHERE ag.animal_id=a.id AND ag.code = ?)");args=append(args,v) }
	if v:=c.Query("alarm");v=="1" { where=append(where,"EXISTS (SELECT 1 FROM animal_events ev WHERE ev.animal_id=a.id AND ev.type='vet_procedure' AND ev.deleted_at IS NULL AND ev.payload->>'result'='positive')") }
	if v:=c.Query("phys");v!="" { if v=="on_treatment" { where=append(where,"(s.treatment_until >= ? OR s.milk_withhold_until >= ?)");args=append(args,asOfDate,asOfDate) } else { where=append(where,"s.phys = ?");args=append(args,v) } }
	whereSQL:="";if len(where)>0{whereSQL=" WHERE "+strings.Join(where," AND ")}
	sortCols:=map[string]string{"inv":"CASE WHEN inv.value ~ '^[0-9]+$' THEN inv.value::bigint END","name":"a.name","birth_date":"a.birth_date","group":"g.sort","dim":"s.dim","last_milk_kg":"s.last_milk_kg","gaps_count":"coalesce(gc.gaps_count,0)"}
	sortCol:=sortCols[c.DefaultQuery("sort","inv")];if sortCol==""{sortCol=sortCols["inv"]};direction:="ASC";if c.Query("dir")=="desc"{direction="DESC"}
	limit,offset:=parsePage(c)
	base:=` FROM animals a LEFT JOIN animal_state s ON s.animal_id=a.id LEFT JOIN groups g ON g.id=s.group_id LEFT JOIN LATERAL (SELECT value FROM animal_identifiers i WHERE i.animal_id=a.id AND i.kind='inventory' AND i.valid_from<=? AND (i.valid_to IS NULL OR i.valid_to>=?) ORDER BY i.valid_from DESC LIMIT 1) inv ON true LEFT JOIN (SELECT animal_id,count(*) gaps_count FROM animal_gaps GROUP BY animal_id) gc ON gc.animal_id=a.id`
	countArgs:=append([]any{asOfDate,asOfDate},args...);var total int64;if err:=database.Raw("SELECT count(*)"+base+whereSQL,countArgs...).Scan(&total).Error;err!=nil{fail(c,500,"internal","Не удалось загрузить список животных");return}
	query:="SELECT a.*"+base+whereSQL+" ORDER BY "+sortCol+" "+direction+" NULLS LAST,a.id "+direction+" LIMIT ? OFFSET ?";pageArgs:=append(append([]any{asOfDate,asOfDate},args...),limit,offset)
	var animals []Animal;if err:=database.Raw(query,pageArgs...).Scan(&animals).Error;err!=nil{fail(c,500,"internal","Не удалось загрузить список животных");return}
	items:=make([]gin.H,0,len(animals));for _,a:=range animals{items=append(items,listItem(a))};c.JSON(200,gin.H{"items":items,"total":total,"limit":limit,"offset":offset})
}
func search(c *gin.Context){ term:=strings.TrimSpace(c.Query("q")); if term==""{c.JSON(200,[]any{});return}; if len(term)>100{term=term[:100]}; compact:=strings.ToUpper(strings.Join(strings.Fields(term),"")); if strings.HasPrefix(compact,"T"){compact="KZ"+compact}; like:="%"+compact+"%"; nameLike:="%"+strings.ToUpper(term)+"%";var hits []struct{Animal; Value string `gorm:"column:value"`; Match string `gorm:"column:matched"`; GroupName *string `gorm:"column:group"`}
	database.Raw(`SELECT DISTINCT ON(a.id) a.*,i.value, CASE WHEN i.kind='inventory' THEN 'inv' WHEN i.kind='inzh' THEN 'inzh' ELSE 'name' END matched,g.name AS group FROM animals a LEFT JOIN animal_identifiers i ON i.animal_id=a.id LEFT JOIN animal_state s ON s.animal_id=a.id LEFT JOIN groups g ON g.id=s.group_id WHERE replace(upper(coalesce(i.value,'')),' ','') LIKE ? OR upper(coalesce(a.name,'')) LIKE ? ORDER BY a.id, CASE WHEN a.status='in_herd' THEN 0 ELSE 1 END LIMIT 10`,like,nameLike).Scan(&hits)
	out:=make([]gin.H,0,len(hits));for _,h:=range hits{inv,_:=strconv.Atoi(func()string{if h.Match=="inv"{return h.Value};v,_:=activeIdentifier(h.ID,"inventory",businessDate());return v}()); inzh,_:=activeIdentifier(h.ID,"inzh",businessDate());out=append(out,gin.H{"id":h.ID,"inv":func()any{if inv==0{return nil};return inv}(),"inzh":nilIfEmpty(inzh),"name":h.Name,"group":h.GroupName,"status":h.Status,"matched":h.Match})};c.JSON(200,out)
}

func animalDetail(c *gin.Context) { a,ok:=requireAnimal(c);if !ok{return};c.JSON(200,animalDTO(a)) }
func animalDTO(a Animal) gin.H {
 s:=stateFor(a.ID);item:=listItem(a);item["origin"]=a.Origin;item["origin_country"]=a.OriginCountry;item["foreign_id"]=a.ForeignID;item["arrival_date"]=asDate(a.ArrivalDate);item["created_from"]=a.CreatedFrom
 var identifiers []Identifier;database.Where("animal_id=?",a.ID).Order("kind,valid_from").Find(&identifiers);ids:=[]gin.H{};previous:=[]gin.H{}
 for _,i:=range identifiers {ids=append(ids,gin.H{"kind":i.Kind,"value":i.Value,"valid_from":asDate(i.ValidFrom),"valid_to":asDate(i.ValidTo),"note":i.Note});if i.Kind=="inventory"&&i.ValidFrom!=nil {var old []struct{ID string;Name *string;ValidTo *time.Time};database.Raw("SELECT DISTINCT a.id,a.name,x.valid_to FROM animals a JOIN animal_identifiers x ON x.animal_id=a.id WHERE x.kind='inventory' AND x.value=? AND x.valid_to < ? AND a.id<>?",i.Value,*i.ValidFrom,a.ID).Scan(&old);for _,x:=range old{previous=append(previous,gin.H{"id":x.ID,"name":x.Name,"until":asDate(x.ValidTo)})}}}
 var rawGaps []map[string]any;database.Table("animal_gaps").Select("code,detail").Where("animal_id=?",a.ID).Scan(&rawGaps);var childCount int64;database.Model(&Animal{}).Where("dam_id=?",a.ID).Count(&childCount)
	item["identifiers"]=ids;item["previous_holders"]=previous;item["pedigree"]=pedigreeNode(a,0);item["state"]=gin.H{"group":groupName(s.GroupID),"phys":s.Phys,"lactation_no":s.LactationNo,"dim":s.DIM,"repro":reproStateDTO(a.ID),"milk_withhold":milkWithholdDTO(s),"on_treatment":s.TreatmentUntil!=nil&&!s.TreatmentUntil.Before(businessDate()),"last_milk":lastMilkDTO(a.ID)};item["gaps"]=gapDTO(rawGaps);item["alarms"]=alarms(a.ID);item["disposal"]=disposalDTO(a.ID);item["source"]=nil;item["offspring_count"]=childCount;return item
}
func pedigreeNode(a Animal,depth int) gin.H {
 node:=gin.H{"animal":pedigreeAnimal(a),"bull":nil,"raw":nil,"dam":nil,"sire":nil}
 if depth>=2{return node}
 if a.DamID!=nil {var dam Animal;if database.First(&dam,"id=?",*a.DamID).Error==nil{node["dam"]=pedigreeNode(dam,depth+1)}}
 if a.SireBullID!=nil {var b struct{ID string;Code string;Name string;BreedID *string;Supplier *string;Country *string};if database.Table("bulls").Where("id=?",*a.SireBullID).Take(&b).Error==nil{node["sire"]=gin.H{"animal":nil,"bull":gin.H{"id":b.ID,"code":b.Code,"name":b.Name,"breed":breedName(b.BreedID),"supplier":b.Supplier,"country":b.Country},"raw":nil,"dam":nil,"sire":nil}}}
 return node
}
func pedigreeAnimal(a Animal) gin.H {
	invText,_:=activeIdentifier(a.ID,"inventory",businessDate());inzh,_:=activeIdentifier(a.ID,"inzh",businessDate());var inv any;if n,err:=strconv.Atoi(invText);err==nil{inv=n}
	return gin.H{"id":a.ID,"inv":inv,"inzh":nilIfEmpty(inzh),"name":a.Name,"birth_date":asDate(a.BirthDate),"breed":breedName(a.BreedID)}
}
func breedName(id *string)any{if id==nil{return nil};var n string;database.Table("breeds").Select("name").Where("id = ?",*id).Scan(&n);return nilIfEmpty(n)}
func gapDTO(raw []map[string]any) []gin.H {out:=[]gin.H{};for _,g:=range raw{out=append(out,gin.H{"code":g["code"],"text":g["detail"]})};return out}
func alarms(id string)[]gin.H{var rows []Event;database.Where("animal_id = ? AND type = 'vet_procedure' AND payload->>'result' = 'positive' AND deleted_at IS NULL",id).Find(&rows);out:=[]gin.H{};for _,e:=range rows{var p map[string]any;json.Unmarshal(e.Payload,&p);if strings.Contains(strings.ToLower(fmt.Sprint(p["procedure"])),"лейк")||p["code"]=="leukosis"{out=append(out,gin.H{"code":"leukosis_positive","date":e.EventDate.Format("2006-01-02"),"text":"Положительный результат исследования на лейкоз"})}};return out}
func disposalDTO(id string)any{var e Event;if database.Where("animal_id = ? AND type='disposal' AND deleted_at IS NULL",id).Order("event_date DESC").First(&e).Error!=nil{return nil};var p map[string]any;json.Unmarshal(e.Payload,&p);return gin.H{"date":e.EventDate.Format("2006-01-02"),"kind":p["kind"],"reason":p["reason"],"live_weight_kg":p["live_weight_kg"],"act_no":p["act_no"]}}
