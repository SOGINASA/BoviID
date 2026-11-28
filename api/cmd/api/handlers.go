package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

func requireAnimal(c *gin.Context) (Animal,bool) { var a Animal; if database.First(&a,"id = ?",c.Param("id")).Error!=nil { fail(c,404,"not_found","Животное не найдено"); return a,false }; return a,true }
func sourceDTO(e Event) any { if e.BatchID==nil||e.SourceSheet==nil||e.SourceRow==nil{return nil};return gin.H{"sheet":*e.SourceSheet,"row":*e.SourceRow} }
func eventPayload(e Event) map[string]any { out:=map[string]any{};_ = json.Unmarshal(e.Payload,&out);return out }
func timeline(c *gin.Context) { a,ok:=requireAnimal(c);if !ok{return};var events []Event;q:=database.Where("animal_id = ? AND deleted_at IS NULL",a.ID);if types:=strings.TrimSpace(c.Query("types"));types!=""{allowed:=strings.Split(types,",");q=q.Where("type IN ?",allowed)};if q.Order("event_date DESC, created_at DESC").Find(&events).Error!=nil{fail(c,500,"internal","Не удалось загрузить историю животного");return};items:=make([]gin.H,0,len(events));for _,e:=range events{p:=eventPayload(e);title:=fmt.Sprint(p["title"]);if title=="<nil>"{title=eventTitle(e.Type,p)};summary:=fmt.Sprint(p["summary"]);if summary=="<nil>"{summary=eventSummary(e.Type,p)};var actor User;database.Select("full_name,role").First(&actor,"id = ?",e.CreatedBy);items=append(items,gin.H{"id":e.ID,"type":e.Type,"date":e.EventDate.Format("2006-01-02"),"title":title,"summary":summary,"actor":nilIfEmpty(actor.FullName),"actor_role":nilIfEmpty(actor.Role),"source":sourceDTO(e),"match":coalesce(e.MatchConfidence,"exact"),"created_at":e.CreatedAt})};c.JSON(200,items) }
func eventTitle(typ string,p map[string]any) string { switch typ {case "insemination":return "Осеменение";case "pregnancy_check":return "Проверка стельности";case "calving":return "Отёл";case "milk_test":return "Контрольная дойка";case "treatment":return "Лечение";case "vet_procedure":return fmt.Sprint(p["procedure"]);case "movement":return "Перемещение";case "disposal":return "Выбытие";default:return typ} }
func eventSummary(typ string,p map[string]any) string { fields:=[]string{};for _,k:=range []string{"diagnosis","drug","procedure","result","reason","to_group","bull","milk_kg"}{if v,ok:=p[k];ok&&v!=nil&&fmt.Sprint(v)!=""{fields=append(fields,fmt.Sprint(v))}};if len(fields)==0{return eventTitle(typ,p)};return strings.Join(fields," · ") }
func coalesce(v, fallback string) string {if v==""{return fallback};return v}
func eventsFor(c *gin.Context,typ string)([]Event,bool){a,ok:=requireAnimal(c);if !ok{return nil,false};var es []Event;if database.Where("animal_id = ? AND type = ? AND deleted_at IS NULL",a.ID,typ).Order("event_date DESC, created_at DESC").Find(&es).Error!=nil{fail(c,500,"internal","Не удалось загрузить записи");return nil,false};return es,true}
func eventList(typ string) gin.HandlerFunc { return func(c *gin.Context){es,ok:=eventsFor(c,typ);if !ok{return};out:=make([]gin.H,0,len(es));for _,e:=range es{p:=eventPayload(e);x:=gin.H{"id":e.ID,"date":e.EventDate.Format("2006-01-02"),"source":sourceDTO(e)};for k,v:=range p{x[k]=v};out=append(out,x)};c.JSON(200,out)} }
func lactations(c *gin.Context){a,ok:=requireAnimal(c);if !ok{return};var calvings []Event;database.Where("animal_id = ? AND type = 'calving' AND deleted_at IS NULL",a.ID).Order("event_date ASC").Find(&calvings);var tests []Event;database.Where("animal_id = ? AND type = 'milk_test' AND deleted_at IS NULL",a.ID).Order("event_date ASC").Find(&tests);out:=[]gin.H{};for i,cal:=range calvings{cp:=eventPayload(cal);n:=i+1;if v,err:=strconv.Atoi(fmt.Sprint(cp["lactation_no"]));err==nil&&v>0{n=v};start:=cal.EventDate;var end *time.Time;if i+1<len(calvings){t:=calvings[i+1].EventDate;end=&t};points:=[]gin.H{};var milk float64;var count int;var peak float64;for _,te:=range tests{if te.EventDate.Before(start)||(end!=nil&&!te.EventDate.Before(*end)){continue};p:=eventPayload(te);kg,ok:=number(p["milk_kg"]);if ok&&p["suspect"]!=true{milk+=kg;count++;if kg>peak{peak=kg}};dim:=int(te.EventDate.Sub(start).Hours()/24);points=append(points,gin.H{"date":te.EventDate.Format("2006-01-02"),"dim":dim,"milk_kg":p["milk_kg"],"fat_pct":p["fat_pct"],"protein_pct":p["protein_pct"],"scc_k":p["scc_k"],"suspect":p["suspect"]==true})};var days int;stop:=time.Now();if end!=nil{stop=*end};days=int(stop.Sub(start).Hours()/24);var avg any;if count>0{avg=milk/float64(count)};out=append(out,gin.H{"id":cal.ID,"number":n,"start_date":start.Format("2006-01-02"),"end_date":asDate(end),"days":days,"yield_305":nil,"complete_305":false,"peak_kg":nilIfZero(peak),"avg_fat":nil,"avg_protein":nil,"tests":points,"average_test_kg":avg})};c.JSON(200,out)}
func nilIfZero(n float64)any{if n==0{return nil};return n}
func number(v any)(float64,bool){switch x:=v.(type){case float64:return x,true;case int:return float64(x),true;case json.Number:n,e:=x.Float64();return n,e==nil;case string:n,e:=strconv.ParseFloat(strings.ReplaceAll(x,",","."),64);return n,e==nil};return 0,false}
func reproduction(c *gin.Context) {
 es,ok:=eventsFor(c,"insemination");if !ok{return}
 insems:=[]gin.H{}
 for _,e:=range es { p:=eventPayload(e); bull:=p["bull"];bullCode:=p["bull_code"];if id:=stringValue(p["bull_id"]);id!="" { var row struct{Name string;Code string};database.Table("bulls").Select("name,code").Where("id = ?",id).Scan(&row);if row.Name!=""{bull=row.Name};if row.Code!=""{bullCode=row.Code} };insems=append(insems,gin.H{"id":e.ID,"date":e.EventDate.Format("2006-01-02"),"bull":bull,"bull_code":bullCode,"sexed":p["sexed"],"technician":p["technician"],"heat_detection":coalesce(stringValue(p["heat_detection"]),"observation"),"check_date":p["check_date"],"check_result":p["check_result"],"source":sourceDTO(e)}) }
 a,ok:=requireAnimal(c);if !ok{return};var calves []Event;database.Where("animal_id = ? AND type='calving' AND deleted_at IS NULL",a.ID).Order("event_date DESC").Find(&calves);calDtos:=make([]gin.H,0,len(calves));for _,e:=range calves{calDtos=append(calDtos,calvingDTO(e,eventPayload(e)))};c.JSON(200,gin.H{"inseminations":insems,"calvings":calDtos})
}
func calvingDTO(e Event,p map[string]any)gin.H{return gin.H{"id":e.ID,"date":e.EventDate.Format("2006-01-02"),"lactation_no":p["lactation_no"],"ease":p["ease"],"twins":p["twins"],"retained_placenta":p["retained_placenta"],"calves":coalesceJSON(p["calves"],[]any{}),"source":sourceDTO(e)}}
func coalesceJSON(v any,fallback any)any{if v==nil{return fallback};return v}
func health(c *gin.Context){a,ok:=requireAnimal(c);if !ok{return};var es []Event;database.Where("animal_id = ? AND type IN ? AND deleted_at IS NULL",a.ID,[]string{"treatment","vet_procedure"}).Order("event_date DESC").Find(&es);treatments:=[]gin.H{};procedures:=[]gin.H{};for _,e:=range es{p:=eventPayload(e);if e.Type=="treatment"{treatments=append(treatments,gin.H{"id":e.ID,"date":e.EventDate.Format("2006-01-02"),"diagnosis":p["diagnosis"],"diagnosis_raw":coalesceJSON(p["diagnosis_raw"],p["diagnosis"]),"category":p["category"],"drug":p["drug"],"dose":p["dose"],"route":p["route"],"course_days":p["course_days"],"milk_withdrawal_days":p["milk_withdrawal_days"],"milk_ok_from":asDate(eventDate(p["milk_ok_from"])),"vet":p["vet"],"match":coalesce(e.MatchConfidence,"exact"),"source":sourceDTO(e)})}else{procedures=append(procedures,procedureDTO(e,p))}};c.JSON(200,gin.H{"treatments":treatments,"procedures":procedures})}
func eventDate(v any)*time.Time{if v==nil{return nil};t,e:=time.Parse("2006-01-02",fmt.Sprint(v));if e!=nil{return nil};return &t}
func procedureDTO(e Event,p map[string]any)gin.H{return gin.H{"id":e.ID,"date":e.EventDate.Format("2006-01-02"),"procedure":p["procedure"],"code":p["code"],"kind":p["kind"],"product":p["product"],"batch_no":p["batch_no"],"result":p["result"],"source":sourceDTO(e)}}
func offspring(c *gin.Context){a,ok:=requireAnimal(c);if !ok{return};var animals []Animal;database.Where("dam_id = ?",a.ID).Order("birth_date DESC").Find(&animals);out:=[]gin.H{};for _,x:=range animals{i:=listItem(x);out=append(out,gin.H{"id":x.ID,"inv":i["inv"],"name":x.Name,"sex":x.Sex,"birth_date":asDate(x.BirthDate),"status":x.Status})};c.JSON(200,out)}
func animalChanges(c *gin.Context){a,ok:=requireAnimal(c);if !ok{return};var es []Event;database.Where("animal_id = ? AND deleted_at IS NULL",a.ID).Order("created_at DESC").Limit(300).Find(&es);out:=[]gin.H{};for _,e:=range es{var u User;database.Select("full_name,role").First(&u,"id = ?",e.CreatedBy);p:=eventPayload(e);out=append(out,gin.H{"id":e.ID,"at":e.CreatedAt,"has_time":e.Source=="manual","who":u.FullName,"who_role":u.Role,"what":eventSummary(e.Type,p),"source":sourceDTO(e),"kind":"event"})};c.JSON(200,out)}
func certificate(c *gin.Context){a,ok:=requireAnimal(c);if !ok{return};var procs,treats,cals []Event;database.Where("animal_id = ? AND type='vet_procedure' AND deleted_at IS NULL",a.ID).Order("event_date DESC").Find(&procs);database.Where("animal_id = ? AND type='treatment' AND event_date >= ? AND deleted_at IS NULL",a.ID,businessDate().AddDate(-1,0,0)).Order("event_date DESC").Find(&treats);database.Where("animal_id = ? AND type='calving' AND deleted_at IS NULL",a.ID).Order("event_date DESC").Find(&cals);allProcs:=[]gin.H{};for _,e:=range procs{allProcs=append(allProcs,procedureDTO(e,eventPayload(e)))};allTreats:=[]gin.H{};for _,e:=range treats{p:=eventPayload(e);allTreats=append(allTreats,gin.H{"id":e.ID,"date":e.EventDate.Format("2006-01-02"),"diagnosis":p["diagnosis"],"diagnosis_raw":p["diagnosis_raw"],"category":p["category"],"drug":p["drug"],"dose":p["dose"],"route":p["route"],"course_days":p["course_days"],"milk_withdrawal_days":p["milk_withdrawal_days"],"milk_ok_from":p["milk_ok_from"],"vet":p["vet"],"match":coalesce(e.MatchConfidence,"exact"),"source":sourceDTO(e)})};calDtos:=[]gin.H{};for _,e:=range cals{calDtos=append(calDtos,calvingDTO(e,eventPayload(e)))};detail:=animalDTO(a);var lcount int64;database.Model(&Event{}).Where("animal_id = ? AND type='calving' AND deleted_at IS NULL",a.ID).Count(&lcount);var link PublicLink;var publicToken any;if database.Where("animal_id=? AND revoked_at IS NULL",a.ID).First(&link).Error==nil{if token,err:=decryptPublicToken(link.TokenCiphertext);err==nil{publicToken=token}};c.JSON(200,gin.H{"generated_at":time.Now(),"animal":detail,"tests":filterProcedureKind(allProcs,"test"),"vaccinations":filterProcedureKind(allProcs,"vaccination"),"diseases_12m":allTreats,"calvings":calDtos,"productivity":gin.H{"lactations":lcount,"avg_305":nil,"last_305":nil},"public_token":publicToken}) }
func filterProcedureKind(items []gin.H,kind string)[]gin.H{out:=[]gin.H{};for _,p:=range items{if p["kind"]==kind{out=append(out,p)}};return out}

func createEvent(typ string) gin.HandlerFunc {
 return func(c *gin.Context) {
  u,ok:=current(c); if !ok{return}
  a,ok:=requireAnimal(c); if !ok{return}
  var payload map[string]any
  if c.ShouldBindJSON(&payload)!=nil { fail(c,400,"invalid_json","Некорректный JSON"); return }
  rawDate,ok:=payload["date"].(string); if !ok { fail(c,422,"validation","Укажите дату",map[string]string{"date":"Поле обязательно"}); return }
  date,err:=time.Parse("2006-01-02",rawDate); if err!=nil { fail(c,422,"validation","Проверьте дату",map[string]string{"date":"Ожидается формат ГГГГ-ММ-ДД"}); return }
  if date.After(localToday()) { fail(c,422,"validation","Дата не может быть в будущем",map[string]string{"date":"Проверьте дату"}); return }
  if a.Status!="in_herd" { fail(c,409,"invalid_state","Нельзя добавить событие выбывшему животному"); return }
  switch typ {
  case "insemination":
   if stringValue(payload["bull_id"])=="" || stringValue(payload["technician"])=="" { fail(c,422,"validation","Укажите быка и техника"); return }
   if hd:=stringValue(payload["heat_detection"]);hd!="observation"&&hd!="synchronization" { fail(c,422,"validation","Проверьте способ выявления охоты"); return }
   var n int64; database.Table("bulls").Where("id = ?",payload["bull_id"]).Count(&n); if n==0 { fail(c,422,"validation","Бык не найден",map[string]string{"bull_id":"Выберите быка из справочника"}); return }
  case "pregnancy_check":
   result:=stringValue(payload["result"]); if result!="pregnant"&&result!="open" { fail(c,422,"validation","Выберите результат УЗИ"); return }
  case "calving":
   if e:=stringValue(payload["ease"]);e!="easy"&&e!="assisted"&&e!="difficult" { fail(c,422,"validation","Проверьте ход отёла"); return }
   if alive,ok:=payload["calf_alive"].(bool);!ok { fail(c,422,"validation","Укажите исход телёнка"); return } else if alive { if sex:=stringValue(payload["calf_sex"]);sex!="female"&&sex!="male" { fail(c,422,"validation","Укажите пол телёнка"); return } }
  case "treatment":
   if stringValue(payload["diagnosis"])==""||stringValue(payload["drug"])=="" { fail(c,422,"validation","Укажите диагноз и препарат"); return }
   course,withdrawal:=intValue(payload["course_days"]),intValue(payload["milk_withdrawal_days"]); if course<0||withdrawal<0||course>60||withdrawal>60 { fail(c,422,"validation","Проверьте сроки лечения",map[string]string{"course_days":"Допустимо от 0 до 60 дней"}); return }
   treatmentUntil:=date.AddDate(0,0,course); until:=date.AddDate(0,0,course+withdrawal); payload["treatment_until"]=treatmentUntil.Format("2006-01-02"); payload["milk_ok_from"]=until.Format("2006-01-02")
  case "vet_procedure":
   kind:=stringValue(payload["kind"]);if stringValue(payload["procedure"])==""||(kind!="test"&&kind!="vaccination") { fail(c,422,"validation","Укажите вид и тип ветмероприятия"); return }
  case "movement":
   if stringValue(payload["to_group"])=="" { fail(c,422,"validation","Выберите группу назначения"); return }
  case "disposal":
   k:=stringValue(payload["kind"]);if k!="sale"&&k!="breeding_sale"&&k!="cull_sale"&&k!="forced_cull"&&k!="death" { fail(c,422,"validation","Выберите вид выбытия"); return }
  }
  id:=uuid.NewString(); now:=time.Now();raw,_:=json.Marshal(payload)
  e:=Event{ID:id,AnimalID:a.ID,Type:typ,EventDate:date,CreatedAt:now,CreatedBy:u.ID,Source:"manual",Raw:datatypes.JSON(raw),Payload:datatypes.JSON(raw),MatchConfidence:"manual"}
  var calfID string
  err=database.Transaction(func(tx *gorm.DB)error {
   if err:=tx.Create(&e).Error;err!=nil{return err}
   if typ=="pregnancy_check" {
    var ins Event
    err:=tx.Where("animal_id=? AND type='insemination' AND event_date<=? AND deleted_at IS NULL",a.ID,date).Order("event_date DESC,created_at DESC").First(&ins).Error
    if err==nil { p:=eventPayload(ins);p["check_date"]=date.Format("2006-01-02");p["check_result"]=payload["result"];data,_:=json.Marshal(p);if err:=tx.Model(&ins).Update("payload",datatypes.JSON(data)).Error;err!=nil{return err} }
    state:=AnimalState{AnimalID:a.ID};tx.Where("animal_id=?",a.ID).First(&state);if payload["result"]=="pregnant"{state.Phys="pregnant"}else{state.Phys="open"};if err:=tx.Save(&state).Error;err!=nil{return err}
   }
   if typ=="insemination" { state:=AnimalState{AnimalID:a.ID};tx.Where("animal_id=?",a.ID).First(&state);state.Phys="inseminated";days:=0;state.ReproDays=&days;if err:=tx.Save(&state).Error;err!=nil{return err} }
   if typ=="calving" {
    var count int64;tx.Model(&Event{}).Where("animal_id=? AND type='calving' AND deleted_at IS NULL",a.ID).Count(&count);lactNo:=int(count);payload["lactation_no"]=lactNo
    calves:=[]map[string]any{}
    if payload["calf_alive"]==true {
     calfID=uuid.NewString();sex:=stringValue(payload["calf_sex"]);calf:=Animal{ID:calfID,Sex:sex,BirthDate:&date,Origin:"own",DamID:&a.ID,Status:"in_herd",CreatedFrom:"manual"}
     if err:=tx.Create(&calf).Error;err!=nil{return err}
     inv:=strings.TrimSpace(stringValue(payload["calf_inv"]));if inv!="" { if _,err:=strconv.Atoi(inv);err!=nil{return fmt.Errorf("invalid calf inventory number")};ident:=Identifier{ID:uuid.NewString(),AnimalID:calfID,Kind:"inventory",Value:inv,ValidFrom:&date};if err:=tx.Create(&ident).Error;err!=nil{return err} }
     var group Group;tx.Where("name=?","Телята до 3 мес").First(&group);phys:="calf";if sex=="male"{phys="bull_calf"};state:=AnimalState{AnimalID:calfID,GroupID:func()*string{if group.ID==""{return nil};return &group.ID}(),Phys:phys};if err:=tx.Create(&state).Error;err!=nil{return err}
     weight:=payload["calf_weight"];var invNumber any;if inv!=""{n,_:=strconv.Atoi(inv);invNumber=n};calves=append(calves,map[string]any{"animal_id":calfID,"inv":invNumber,"sex":sex,"weight_kg":weight,"alive":true})
    } else { calves=append(calves,map[string]any{"animal_id":nil,"inv":nil,"sex":nil,"weight_kg":nil,"alive":false}) }
    payload["calves"]=calves
    state:=AnimalState{AnimalID:a.ID};tx.Where("animal_id=?",a.ID).First(&state);state.LactationNo=lactNo;if state.LactationNo<1{state.LactationNo=1};state.DIM=new(int);state.Phys="open";if err:=tx.Save(&state).Error;err!=nil{return err}
    raw,_=json.Marshal(payload);if err:=tx.Model(&e).Updates(map[string]any{"payload":datatypes.JSON(raw),"raw":datatypes.JSON(raw)}).Error;err!=nil{return err}
   }
   if typ=="treatment" { treatmentUntil:=date.AddDate(0,0,intValue(payload["course_days"]));milkUntil:=date.AddDate(0,0,intValue(payload["course_days"])+intValue(payload["milk_withdrawal_days"]));var state AnimalState;if err:=tx.Where("animal_id=?",a.ID).First(&state).Error;err!=nil&&err!=gorm.ErrRecordNotFound{return err};state.AnimalID=a.ID;if state.TreatmentUntil==nil||treatmentUntil.After(*state.TreatmentUntil){state.TreatmentUntil=&treatmentUntil};if state.MilkWithholdUntil==nil||!milkUntil.Before(*state.MilkWithholdUntil){state.MilkWithholdUntil=&milkUntil;drug:=stringValue(payload["drug"]);diagnosis:=stringValue(payload["diagnosis"]);state.MilkWithholdDrug=&drug;state.MilkWithholdDiagnosis=&diagnosis;state.MilkWithholdTreatmentID=&id};state.OnTreatment=state.TreatmentUntil!=nil&&!state.TreatmentUntil.Before(businessDate());if err:=tx.Save(&state).Error;err!=nil{return err} }
   if typ=="movement" { var group Group;if tx.Where("name=?",stringValue(payload["to_group"])).First(&group).Error!=nil{return fmt.Errorf("unknown group")};state:=AnimalState{AnimalID:a.ID};if err:=tx.Where("animal_id=?",a.ID).First(&state).Error;err!=nil&&err!=gorm.ErrRecordNotFound{return err};payload["from_group"]=groupName(state.GroupID);state.GroupID=&group.ID;if err:=tx.Save(&state).Error;err!=nil{return err};raw,_=json.Marshal(payload);if err:=tx.Model(&e).Updates(map[string]any{"payload":datatypes.JSON(raw),"raw":datatypes.JSON(raw)}).Error;err!=nil{return err} }
   if typ=="disposal" { status:=map[string]string{"sale":"sold","breeding_sale":"sold","cull_sale":"culled","forced_cull":"culled","death":"died"}[stringValue(payload["kind"])];res:=tx.Model(&Animal{}).Where("id=? AND status='in_herd'",a.ID).Update("status",status);if res.Error!=nil{return res.Error};if res.RowsAffected!=1{return fmt.Errorf("animal state changed concurrently")} }
   summary:=eventTitle(typ,payload)+": "+eventSummary(typ,payload);au:=Audit{ID:uuid.NewString(),UserID:&u.ID,At:now,Entity:"event",EntityID:id,AnimalID:&a.ID,Action:"create",Summary:summary,After:datatypes.JSON(raw)};return tx.Create(&au).Error
  })
  if err!=nil { logger.Error("event transaction failed","request_id",c.GetString("request_id"),"error",err);fail(c,500,"internal","Не удалось сохранить запись");return }
  response:=gin.H{"id":id,"animal_id":a.ID,"message":eventTitle(typ,payload)+" записано"};if typ=="treatment"{response["milk_ok_from"]=payload["milk_ok_from"]};if calfID!=""{response["calf_id"]=calfID};refreshPredictionsAsync(a.ID);c.JSON(201,response)
 }
}
func intValue(v any)int{n,_:=number(v);return int(n)}
func stringValue(v any)string{if v==nil{return ""};return strings.TrimSpace(fmt.Sprint(v))}
func deleteEvent(c *gin.Context) {
	u,ok:=current(c);if !ok{return}
	var e Event;if database.Where("id = ? AND deleted_at IS NULL",c.Param("id")).First(&e).Error!=nil{fail(c,404,"not_found","Запись не найдена");return}
	permission:=map[string]string{"insemination":"repro:write","pregnancy_check":"repro:write","calving":"calvings:write","treatment":"vet:write","vet_procedure":"vet:write","movement":"movements:write","disposal":"disposal:write"}[e.Type]
	allowed:=false;for _,p:=range permissions[u.Role]{if p==permission{allowed=true;break}};if !allowed{fail(c,403,"forbidden","Недостаточно прав для отмены этой записи");return}
	if e.CreatedBy!=u.ID&&u.Role!="admin"{fail(c,403,"forbidden","Отменить запись может только её автор или администратор");return}
	if e.Source!="manual"||time.Since(e.CreatedAt)>15*time.Minute{fail(c,409,"cannot_undo","Отменить можно только недавно внесённую запись");return}
	now:=time.Now();p:=eventPayload(e)
	err:=database.Transaction(func(tx *gorm.DB)error{
		if e.Type=="calving" {for _,calf:=range arrayValue(p["calves"]){id:=stringValue(calf["animal_id"]);if id==""{continue};var count int64;if err:=tx.Model(&Event{}).Where("animal_id=?",id).Count(&count).Error;err!=nil{return err};if count>0{return fmt.Errorf("у созданного при отёле телёнка уже есть история")};if err:=tx.Delete(&Animal{},"id=?",id).Error;err!=nil{return err}}}
		if e.Type=="pregnancy_check" {dateText:=e.EventDate.Format("2006-01-02");var ins Event;if err:=tx.Where("animal_id=? AND type='insemination' AND event_date<=? AND payload->>'check_date'=? AND deleted_at IS NULL",e.AnimalID,e.EventDate,dateText).Order("event_date DESC,created_at DESC").First(&ins).Error;err==nil{ip:=eventPayload(ins);delete(ip,"check_date");delete(ip,"check_result");data,_:=json.Marshal(ip);if err:=tx.Model(&ins).Update("payload",datatypes.JSON(data)).Error;err!=nil{return err}}else if err!=gorm.ErrRecordNotFound{return err}}
		if err:=tx.Model(&e).Update("deleted_at",now).Error;err!=nil{return err}
		if e.Type=="calving" {var remaining []Event;if err:=tx.Where("animal_id=? AND type='calving' AND deleted_at IS NULL",e.AnimalID).Order("event_date DESC").Find(&remaining).Error;err!=nil{return err};state:=stateFor(e.AnimalID);state.LactationNo=len(remaining);state.DIM=nil;state.Phys="open";if len(remaining)>0{dim:=int(businessDate().Sub(remaining[0].EventDate).Hours()/24);if dim<0{dim=0};state.DIM=&dim};if err:=tx.Save(&state).Error;err!=nil{return err}}
		if e.Type=="pregnancy_check" {var latest Event;if err:=tx.Where("animal_id=? AND type='insemination' AND deleted_at IS NULL",e.AnimalID).Order("event_date DESC,created_at DESC").First(&latest).Error;err==nil{ip:=eventPayload(latest);phys:="inseminated";if result:=stringValue(ip["check_result"]);result=="pregnant"||result=="open"{phys=result};if err:=tx.Model(&AnimalState{}).Where("animal_id=?",e.AnimalID).Update("phys",phys).Error;err!=nil{return err}}else if err!=gorm.ErrRecordNotFound{return err}}
		if e.Type=="treatment" {var events []Event;if err:=tx.Where("animal_id=? AND type='treatment' AND deleted_at IS NULL",e.AnimalID).Order("event_date DESC,created_at DESC").Find(&events).Error;err!=nil{return err};var bestCourse,bestMilk *time.Time;var bestMilkDrug,bestMilkDiagnosis *string;var bestMilkID *string;for _,te:=range events{tp:=eventPayload(te);courseEnd:=te.EventDate.AddDate(0,0,intValue(tp["course_days"]));milkEnd:=te.EventDate.AddDate(0,0,intValue(tp["course_days"])+intValue(tp["milk_withdrawal_days"]));if bestCourse==nil||courseEnd.After(*bestCourse){bestCourse=&courseEnd};if bestMilk==nil||milkEnd.After(*bestMilk){bestMilk=&milkEnd;drug:=stringValue(tp["drug"]);diagnosis:=stringValue(tp["diagnosis"]);bestMilkDrug=&drug;bestMilkDiagnosis=&diagnosis;id:=te.ID;bestMilkID=&id}};state:=stateFor(e.AnimalID);state.TreatmentUntil=bestCourse;state.MilkWithholdUntil=bestMilk;state.MilkWithholdDrug=bestMilkDrug;state.MilkWithholdDiagnosis=bestMilkDiagnosis;state.MilkWithholdTreatmentID=bestMilkID;state.OnTreatment=bestCourse!=nil&&!bestCourse.Before(businessDate());if err:=tx.Save(&state).Error;err!=nil{return err}}
		if e.Type=="movement" {from:=stringValue(p["from_group"]);var group Group;var groupID *string;if from!=""&&tx.Where("name=?",from).First(&group).Error==nil{groupID=&group.ID};if err:=tx.Model(&AnimalState{}).Where("animal_id=?",e.AnimalID).Update("group_id",groupID).Error;err!=nil{return err}}
		if e.Type=="disposal" {if err:=tx.Model(&Animal{}).Where("id = ?",e.AnimalID).Update("status","in_herd").Error;err!=nil{return err}}
		return tx.Create(&Audit{ID:uuid.NewString(),UserID:&u.ID,At:now,Entity:"event",EntityID:e.ID,AnimalID:&e.AnimalID,Action:"delete",Summary:"Запись отменена"}).Error
	})
	if err!=nil{if strings.Contains(err.Error(),"у созданного при отёле"){fail(c,409,"has_related_history","Нельзя отменить отёл: у созданного телёнка уже есть история");return};fail(c,500,"internal","Не удалось отменить запись");return}
	refreshPredictionsAsync(e.AnimalID);c.JSON(200,gin.H{"ok":true,"animal_id":e.AnimalID})
}
func arrayValue(v any) []map[string]any {a,ok:=v.([]any);if !ok{return nil};out:=make([]map[string]any,0,len(a));for _,item:=range a{m,ok:=item.(map[string]any);if ok{out=append(out,m)}};return out}
func bulkProcedure(c *gin.Context){u,ok:=current(c);if !ok{return};var body map[string]any;if c.ShouldBindJSON(&body)!=nil{fail(c,400,"invalid_json","Некорректный JSON");return};ids:=[]string{};if group:=stringValue(body["group"]);group!=""{database.Raw("SELECT a.id FROM animals a JOIN animal_state s ON s.animal_id=a.id JOIN groups g ON g.id=s.group_id WHERE a.status='in_herd' AND g.name=?",group).Scan(&ids)}else if raw,ok:=body["animal_ids"].([]any);ok{for _,v:=range raw{ids=append(ids,stringValue(v))}};if len(ids)==0{fail(c,422,"validation","В группе нет животных",map[string]string{"group":"Выберите группу"});return};if len(ids)>1000{fail(c,422,"validation","Слишком много животных в одной операции");return};date:=stringValue(body["date"]);d,err:=time.Parse("2006-01-02",date);if err!=nil{fail(c,422,"validation","Проверьте дату",map[string]string{"date":"Поле обязательно"});return};now:=time.Now();err=database.Transaction(func(tx *gorm.DB)error{for _,id:=range ids{var a Animal;if tx.First(&a,"id = ? AND status='in_herd'",id).Error!=nil{return fmt.Errorf("animal not found")};raw,_:=json.Marshal(body);e:=Event{ID:uuid.NewString(),AnimalID:id,Type:"vet_procedure",EventDate:d,CreatedAt:now,CreatedBy:u.ID,Source:"manual",Raw:datatypes.JSON(raw),Payload:datatypes.JSON(raw),MatchConfidence:"manual"};if err:=tx.Create(&e).Error;err!=nil{return err};animalID:=id;if err:=tx.Create(&Audit{ID:uuid.NewString(),UserID:&u.ID,At:now,Entity:"event",EntityID:e.ID,AnimalID:&animalID,Action:"create",Summary:"Ветмероприятие: "+stringValue(body["procedure"])}).Error;err!=nil{return err}};return nil});if err!=nil{fail(c,422,"validation","Не удалось записать мероприятие для выбранной группы");return};c.JSON(201,gin.H{"count":len(ids),"message":fmt.Sprintf("%s: записано на %d гол.",stringValue(body["procedure"]),len(ids))})}

func herdSummary(c *gin.Context) {
 type row struct { Name string; Kind string; Total int64; Pregnant int64; Open int64; Inseminated int64; OnTreatment int64; WithGaps int64 }
 var groups []row
 err:=database.Raw(`SELECT coalesce(g.name,'Без группы') name,coalesce(g.kind,'unknown') kind,count(*) total,count(*) FILTER (WHERE s.phys='pregnant') pregnant,count(*) FILTER (WHERE s.phys='open') open,count(*) FILTER (WHERE s.phys='inseminated') inseminated,count(*) FILTER (WHERE coalesce(s.on_treatment,false) OR s.milk_withhold_until >= ?) on_treatment,count(*) FILTER (WHERE EXISTS (SELECT 1 FROM animal_gaps ag WHERE ag.animal_id=a.id)) with_gaps FROM animals a LEFT JOIN animal_state s ON s.animal_id=a.id LEFT JOIN groups g ON g.id=s.group_id WHERE a.status='in_herd' GROUP BY g.name,g.kind ORDER BY min(g.sort),g.name`,asOfDate).Scan(&groups).Error
 if err!=nil { fail(c,500,"internal","Не удалось загрузить картину стада");return }
 out:=[]gin.H{};var total,withGaps,onTreatment,lactating int64
 for _,g:=range groups { total+=g.Total;withGaps+=g.WithGaps;onTreatment+=g.OnTreatment;if g.Kind=="lactating"{lactating+=g.Total};out=append(out,gin.H{"name":g.Name,"kind":g.Kind,"total":g.Total,"pregnant":g.Pregnant,"open":g.Open,"inseminated":g.Inseminated,"on_treatment":g.OnTreatment,"with_gaps":g.WithGaps}) }
 var milk int64;database.Model(&AnimalState{}).Joins("JOIN animals a ON a.id=animal_state.animal_id").Where("a.status='in_herd' AND milk_withhold_until >= ?",asOfDate).Count(&milk)
 var alarmCount int64;database.Model(&Event{}).Where("type='vet_procedure' AND payload->>'result'='positive' AND deleted_at IS NULL AND (lower(coalesce(payload->>'procedure','')) LIKE ? OR payload->>'code'='leukosis')","%лейк%").Count(&alarmCount)
 c.JSON(200,gin.H{"as_of":asOfDate,"totals":gin.H{"in_herd":total,"lactating":lactating,"avg_milk_last_test":nil,"last_test_month":nil,"with_gaps":withGaps,"alarms":alarmCount,"milk_withhold":milk},"groups":out,"monthly_milk":[]any{},"disposal_reasons":[]any{}})
}
func herdGaps(c *gin.Context){limit,offset:=parsePage(c);type item struct{Animal; Code string `gorm:"column:gap_code"`; Detail string `gorm:"column:detail"`};q:=database.Model(&Animal{}).Joins("JOIN animal_gaps ag ON ag.animal_id=animals.id").Where("animals.status='in_herd'");if code:=c.Query("code");code!=""{q=q.Where("ag.code = ?",code)};var total int64;q.Count(&total);var rows []item;q.Select("animals.*,ag.code gap_code,ag.detail").Order("ag.code,animals.id").Limit(limit).Offset(offset).Find(&rows);grouped:=map[string]map[string]any{};order:=[]string{};for _,r:=range rows{v,ok:=grouped[r.ID];if !ok{v=listItem(r.Animal);v["gaps"]=[]gin.H{};grouped[r.ID]=v;order=append(order,r.ID)};v["gaps"]=append(v["gaps"].([]gin.H),gin.H{"code":r.Code,"text":r.Detail})};animals:=[]gin.H{};for _,id:=range order{animals=append(animals,grouped[id])};codeCounts:=[]gin.H{};var cc []struct{Code string;Count int64};database.Table("animal_gaps ag").Select("ag.code,count(distinct ag.animal_id) count").Joins("JOIN animals a ON a.id=ag.animal_id").Where("a.status='in_herd'").Group("ag.code").Order("count DESC").Scan(&cc);for _,x:=range cc{codeCounts=append(codeCounts,gin.H{"code":x.Code,"title":gapTitle(x.Code),"count":x.Count})};c.JSON(200,gin.H{"total":total,"codes":codeCounts,"page":gin.H{"items":animals,"total":total,"limit":limit,"offset":offset}})}
func gapTitle(code string)string{titles:=map[string]string{"no_inzh":"Нет ИНЖ","no_dam":"Нет матери","no_sire":"Нет отца","no_vet_events":"Нет ветмероприятий","overdue_test":"Просрочено исследование","calving_no_insemination":"Отёл без осеменения","lactation_no_milk_tests":"Нет контрольных доек","unresolved_records":"Есть неразобранные записи","group_mismatch":"Не совпадает группа","missed_milk_test_month":"Нет контрольной дойки за месяц"};if t:=titles[code];t!=""{return t};return code}
func today(c *gin.Context) {
	u,ok:=current(c);if !ok{return}
	date:=businessDate();daysBetween:=func(d time.Time)int{return int(date.Sub(d).Hours()/24)}
	var animals []Animal;if database.Where("status='in_herd'").Find(&animals).Error!=nil{fail(c,500,"internal","Не удалось загрузить списки на сегодня");return}
	rowFor:=func(a Animal,cells gin.H)gin.H{inv,_:=activeIdentifier(a.ID,"inventory",date);var invNo *int;if n,e:=strconv.Atoi(inv);e==nil{invNo=&n};s:=stateFor(a.ID);return gin.H{"animal_id":a.ID,"inv":invNo,"name":a.Name,"group":groupName(s.GroupID),"cells":cells}}
	lists:=[]gin.H{}
	var milkRows []struct{Animal Animal; State AnimalState}
	for _,a:=range animals{s:=stateFor(a.ID);if s.MilkWithholdUntil!=nil&&!s.MilkWithholdUntil.Before(date){milkRows=append(milkRows,struct{Animal Animal;State AnimalState}{a,s})}}
	milk:=[]gin.H{};for _,v:=range milkRows{milk=append(milk,rowFor(v.Animal,gin.H{"drug":v.State.MilkWithholdDrug,"diagnosis":v.State.MilkWithholdDiagnosis,"until":v.State.MilkWithholdUntil.Format("2006-01-02"),"left":daysBetween(*v.State.MilkWithholdUntil)}))}
	lists=append(lists,gin.H{"key":"milk_withhold","title":"Молоко не сдавать","empty":"Сегодня нет коров с ограничением по молоку","total":len(milk),"columns":[]gin.H{{"key":"drug","title":"Препарат"},{"key":"diagnosis","title":"Диагноз"},{"key":"until","title":"Можно сдавать с"},{"key":"left","title":"Осталось, дн.","numeric":true}},"rows":milk})
	can:=func(p string)bool{for _,v:=range permissions[u.Role]{if v==p{return true}};return false}
	if can("repro:read")||can("calvings:write") {
		checks,calvings,repeats:=[]gin.H{},[]gin.H{},[]gin.H{}
		for _,a:=range animals { var ins []Event;database.Where("animal_id=? AND type='insemination' AND deleted_at IS NULL AND event_date<=?",a.ID,date).Order("event_date DESC,created_at DESC").Find(&ins);if len(ins)==0{continue};latest:=ins[0];p:=eventPayload(latest);result:=stringValue(p["check_result"]);since:=latest.EventDate;checkDate:=eventDate(p["check_date"]);if checkDate!=nil{since=*checkDate}
			if can("repro:read")&&result==""&&daysBetween(latest.EventDate)>=30 {bull:=p["bull"];if id:=stringValue(p["bull_id"]);id!=""{var b struct{Name string};database.Table("bulls").Select("name").Where("id=?",id).Scan(&b);if b.Name!=""{bull=b.Name}};overdue:=any(nil);if daysBetween(latest.EventDate)>40{overdue="просрочено"};checks=append(checks,rowFor(a,gin.H{"inseminated":latest.EventDate.Format("2006-01-02"),"days":daysBetween(latest.EventDate),"bull":bull,"overdue":overdue}))}
			if (can("repro:read")||can("calvings:write"))&&result=="pregnant" {expected:=latest.EventDate.AddDate(0,0,280);left:=daysBetween(expected);if left<=30&&left>=-14{note:=any(nil);if left<0{note="перехаживает"};s:=stateFor(a.ID);cells:=gin.H{"expected":expected.Format("2006-01-02"),"left":left};if can("repro:read"){cells["lactation"]=s.LactationNo+1;cells["note"]=note};calvings=append(calvings,rowFor(a,cells))}}
			if can("repro:read"){n:=0;for _,e:=range ins{ep:=eventPayload(e);if stringValue(ep["check_result"])!="open"{break};n++};if n>=3{repeats=append(repeats,rowFor(a,gin.H{"attempts":n,"last":since.Format("2006-01-02"),"dim":stateFor(a.ID).DIM}))}}
		}
		sort.Slice(checks,func(i,j int)bool{return checks[i]["cells"].(gin.H)["days"].(int)>checks[j]["cells"].(gin.H)["days"].(int)})
		sort.Slice(calvings,func(i,j int)bool{return calvings[i]["cells"].(gin.H)["left"].(int)<calvings[j]["cells"].(gin.H)["left"].(int)})
		if can("repro:read"){lists=append(lists,gin.H{"key":"preg_check","title":"УЗИ к проведению","empty":"Нет осеменённых коров, которым пора на УЗИ","total":len(checks),"columns":[]gin.H{{"key":"inseminated","title":"Осеменение"},{"key":"days","title":"Дней","numeric":true},{"key":"bull","title":"Бык"},{"key":"overdue","title":""}},"rows":checks})}
		if can("repro:read"){lists=append(lists,gin.H{"key":"calvings","title":"Ожидаемые отёлы, 30 дней","empty":"В ближайший месяц отёлов не ожидается","total":len(calvings),"columns":[]gin.H{{"key":"expected","title":"Ожидаемая дата"},{"key":"left","title":"Через, дн.","numeric":true},{"key":"lactation","title":"Лактация","numeric":true},{"key":"note","title":""}},"rows":calvings})}else if can("calvings:write"){lists=append(lists,gin.H{"key":"calvings","title":"Ожидаемые отёлы, 30 дней","empty":"В ближайший месяц отёлов не ожидается","total":len(calvings),"columns":[]gin.H{{"key":"expected","title":"Ожидаемая дата"},{"key":"left","title":"Через, дн.","numeric":true}},"rows":calvings})}
		if can("repro:read"){lists=append(lists,gin.H{"key":"repeat_breeders","title":"3+ неудачных осеменения подряд","empty":"Нет коров с повторными неудачными осеменениями","total":len(repeats),"columns":[]gin.H{{"key":"attempts","title":"Неудач подряд","numeric":true},{"key":"last","title":"Последнее УЗИ"},{"key":"dim","title":"Дней доения","numeric":true}},"rows":repeats})}
	}
	if u.Role!="operator" {scc:=[]gin.H{};cutoff:=date.AddDate(0,0,-45);for _,a:=range animals{var tests []Event;database.Where("animal_id=? AND type='milk_test' AND event_date>=? AND event_date<=? AND deleted_at IS NULL",a.ID,cutoff,date).Order("event_date DESC,created_at DESC").Find(&tests);values:=[]struct{date time.Time;kg float64}{};for _,e:=range tests{p:=eventPayload(e);if p["suspect"]==true{continue};if kg,ok:=number(p["scc_k"]);ok{values=append(values,struct{date time.Time;kg float64}{e.EventDate,kg});if len(values)==2{break}}};if len(values)==2&&values[0].kg>200&&values[1].kg>200{scc=append(scc,rowFor(a,gin.H{"prev":values[1].kg,"last":values[0].kg,"date":values[0].date.Format("2006-01-02")}))}};sort.Slice(scc,func(i,j int)bool{return scc[i]["cells"].(gin.H)["last"].(float64)>scc[j]["cells"].(gin.H)["last"].(float64)});lists=append(lists,gin.H{"key":"high_scc","title":"Сом. клетки выше 200 тыс./мл две дойки подряд","empty":"Нет коров с ростом соматических клеток","total":len(scc),"columns":[]gin.H{{"key":"prev","title":"Предыдущая","numeric":true},{"key":"last","title":"Последняя","numeric":true},{"key":"date","title":"Дата дойки"}},"rows":scc})}
	if can("vet:write")||u.Role=="manager" { overdue:=[]gin.H{};for _,a:=range animals{var texts []string;database.Table("animal_gaps").Where("animal_id=? AND code='overdue_test'",a.ID).Pluck("detail",&texts);if len(texts)>0{overdue=append(overdue,rowFor(a,gin.H{"what":strings.Join(texts,"; ")}))}};lists=append(lists,gin.H{"key":"overdue_tests","title":"Просроченные исследования","empty":"Все исследования в срок","total":len(overdue),"columns":[]gin.H{{"key":"what","title":"Что просрочено"}},"rows":overdue})}
	c.JSON(200,gin.H{"as_of":asOfDate,"lists":lists})
}

// publicOverview returns only aggregate statistics used by the unauthenticated landing page.
func publicOverview(c *gin.Context) {
	type totals struct { Animals int64; InHerd int64; Lactating int64 }
	var herd totals
	if err:=database.Raw(`SELECT count(*) AS animals,
		count(*) FILTER (WHERE a.status='in_herd') AS in_herd,
		count(*) FILTER (WHERE a.status='in_herd' AND s.dim IS NOT NULL) AS lactating
		FROM animals a LEFT JOIN animal_state s ON s.animal_id=a.id`).Scan(&herd).Error;err!=nil{fail(c,500,"internal","Не удалось загрузить публичную сводку");return}
	type eventCount struct { Type string; Count int64 }
	var counts []eventCount
	if err:=database.Raw("SELECT type,count(*) AS count FROM animal_events WHERE deleted_at IS NULL GROUP BY type").Scan(&counts).Error;err!=nil{fail(c,500,"internal","Не удалось загрузить публичную сводку");return}
	events:=int64(0);byType:=map[string]int64{};for _,v:=range counts{events+=v.Count;byType[v.Type]=v.Count}
	var periodFrom string
	if err:=database.Raw("SELECT coalesce(to_char(min(event_date),'YYYY-MM-DD'),'') FROM animal_events WHERE type='milk_test' AND deleted_at IS NULL").Scan(&periodFrom).Error;err!=nil{fail(c,500,"internal","Не удалось загрузить период данных");return}
	var milkWithhold int64
	if err:=database.Model(&AnimalState{}).Joins("JOIN animals a ON a.id=animal_state.animal_id").Where("a.status='in_herd' AND animal_state.milk_withhold_until >= ?",businessDate()).Count(&milkWithhold).Error;err!=nil{fail(c,500,"internal","Не удалось загрузить сводку ограничений по молоку");return}
	var calvesFromLog int64
	if err:=database.Model(&Animal{}).Where("created_from='calving_log'").Count(&calvesFromLog).Error;err!=nil{fail(c,500,"internal","Не удалось загрузить сводку по телятам");return}
	type sheetStat struct { Rows int64 `json:"rows"`; Accepted int64 `json:"accepted"`; Fixed int64 `json:"fixed"`; Review int64 `json:"review"` }
	type importStats struct { Totals sheetStat `json:"totals"`; Sheets []sheetStat `json:"sheets"` }
	var imported importStats;var batch ImportBatch
	batchResult:=database.Where("status='done'").Order("started_at DESC").First(&batch)
	if batchResult.Error!=nil&&batchResult.Error!=gorm.ErrRecordNotFound{fail(c,500,"internal","Не удалось загрузить статистику импорта");return}
	if batchResult.Error==nil{_ = json.Unmarshal(batch.Stats,&imported)}
	if imported.Totals.Rows==0&&len(imported.Sheets)>0{for _,s:=range imported.Sheets{imported.Totals.Rows+=s.Rows;imported.Totals.Accepted+=s.Accepted;imported.Totals.Fixed+=s.Fixed;imported.Totals.Review+=s.Review}}
	var treatments []Event
	if err:=database.Where("type='treatment' AND deleted_at IS NULL").Find(&treatments).Error;err!=nil{fail(c,500,"internal","Не удалось загрузить справку о сроках препаратов");return}
	drugSet:=map[string]struct{}{}
	for _,e:=range treatments{p:=eventPayload(e);drug:=stringValue(p["drug"]);withdrawal:=intValue(p["milk_withdrawal_days"]);if drug!=""&&withdrawal>0{drugSet[fmt.Sprintf("%s — %d дн.",drug,withdrawal)]=struct{}{}}}
	drugs:=make([]string,0,len(drugSet));for drug:=range drugSet{drugs=append(drugs,drug)};sort.Strings(drugs)
	pregnantByGroup:=make([]gin.H,0,4)
	for _,name:=range []string{"Нетели","Дойное 2","Дойное 1","Раздой"}{
		var g struct{Total int64;Pregnant int64}
		if err:=database.Raw(`SELECT count(a.id) AS total,count(a.id) FILTER (WHERE s.phys='pregnant') AS pregnant
			FROM groups gr LEFT JOIN animal_state s ON s.group_id=gr.id LEFT JOIN animals a ON a.id=s.animal_id AND a.status='in_herd'
			WHERE gr.name=?`,name).Scan(&g).Error;err!=nil{fail(c,500,"internal","Не удалось загрузить распределение по группам");return}
		pregnantByGroup=append(pregnantByGroup,gin.H{"group":name,"total":g.Total,"pregnant":g.Pregnant})
	}
	c.JSON(200,gin.H{
		"animals":herd.Animals,"in_herd":herd.InHerd,"lactating":herd.Lactating,
		"sheets":len(imported.Sheets),"rows":imported.Totals.Rows,"fixed":imported.Totals.Fixed,"review":imported.Totals.Review,"accepted":imported.Totals.Accepted,
		"events":events,"milk_tests":byType["milk_test"],"vet_procedures":byType["vet_procedure"],"treatments":byType["treatment"],
		"period_from":nilIfEmpty(periodFrom),"period_to":asOfDate,"from_calving_log":calvesFromLog,"milk_withhold_now":milkWithhold,
		"milk_withhold_drugs":drugs,"pregnant_by_group":pregnantByGroup,
	})
}

func dictionaries(c *gin.Context){groups:=[]gin.H{};var gs []Group;database.Order("sort,name").Find(&gs);for _,g:=range gs{groups=append(groups,gin.H{"name":g.Name,"kind":g.Kind})};type bull struct{ID string;Code string;Name string;Breed string;Supplier *string;Country *string};var bs []bull;database.Raw("SELECT b.id,b.code,b.name,coalesce(br.name,'') breed,b.supplier,b.country FROM bulls b LEFT JOIN breeds br ON br.id=b.breed_id ORDER BY b.name").Scan(&bs);bulls:=[]gin.H{};for _,b:=range bs{bulls=append(bulls,gin.H{"id":b.ID,"code":b.Code,"name":b.Name,"breed":b.Breed,"supplier":b.Supplier,"country":b.Country})};type named struct{Name string;Category string};var diagnoses []named;database.Table("diagnoses").Select("name,category").Order("name").Scan(&diagnoses);ds:=[]gin.H{};for _,d:=range diagnoses{ds=append(ds,gin.H{"name":d.Name,"category":d.Category})};type drug struct{Name string;CourseDays int;Withdrawal int;Route *string;Dose *string};var drugs []drug;database.Table("drugs").Select("name,default_course_days course_days,default_milk_withdrawal_days withdrawal,default_route route,default_dose dose").Order("name").Scan(&drugs);dru:=[]gin.H{};for _,d:=range drugs{dru=append(dru,gin.H{"name":d.Name,"course_days":d.CourseDays,"milk_withdrawal_days":d.Withdrawal,"route":d.Route,"dose":d.Dose})};type proc struct{Name string;Kind string;Product string};var ps []proc;database.Table("procedure_types").Select("name,kind,coalesce(default_product,'') product").Order("name").Scan(&ps);procedures:=[]gin.H{};for _,p:=range ps{procedures=append(procedures,gin.H{"name":p.Name,"kind":p.Kind,"product":p.Product})};staff:=func(role string)[]string{var n []string;database.Table("staff").Where("role = ?",role).Order("name").Pluck("name",&n);return n};c.JSON(200,gin.H{"groups":groups,"bulls":bulls,"diagnoses":ds,"drugs":dru,"procedures":procedures,"technicians":staff("technician"),"vets":staff("vet"),"disposal_reasons":[]string{"продажа","продажа на племя","выбраковка","вынужденная выбраковка","гибель"}})}

func importsList(c *gin.Context){var rows []ImportBatch;database.Order("started_at DESC").Limit(100).Find(&rows);out:=[]gin.H{};for _,b:=range rows{out=append(out,batchDTO(b))};c.JSON(200,out)}
func demoAccounts(c *gin.Context){if !strings.EqualFold(os.Getenv("DEMO_MODE"),"true")||len(os.Getenv("DEMO_PASSWORD"))<12{c.JSON(200,[]any{});return};var users []User;database.Where("active=true AND login IN ?",[]string{"zootech","vet","operator","manager"}).Order("login").Find(&users);out:=[]gin.H{};for _,u:=range users{out=append(out,gin.H{"login":u.Login,"password":os.Getenv("DEMO_PASSWORD"),"full_name":u.FullName,"role":u.Role})};c.JSON(200,out)}
func batchDTO(b ImportBatch)gin.H{stats:=map[string]any{};_ = json.Unmarshal(b.Stats,&stats);user:=any(nil);if b.UserID!=nil{var u User;if database.Select("full_name").First(&u,"id = ?",*b.UserID).Error==nil{user=u.FullName}};return gin.H{"id":b.ID,"file_name":b.FileName,"file_sha256":b.FileSHA256,"started_at":b.StartedAt,"finished_at":b.FinishedAt,"status":b.Status,"user":user,"totals":coalesceJSON(stats["totals"],gin.H{"rows":0,"accepted":0,"fixed":0,"review":0,"rejected":0}),"sheets":coalesceJSON(stats["sheets"],[]any{}),"new_calves_from_calving_log":0}}
func importDetail(c *gin.Context){var b ImportBatch;if database.First(&b,"id = ?",c.Param("id")).Error!=nil{fail(c,404,"not_found","Импорт не найден");return};c.JSON(200,batchDTO(b))}
func uploadImport(c *gin.Context){max:=int64(envInt("UPLOAD_MAX_BYTES",20<<20));c.Request.Body=http.MaxBytesReader(c.Writer,c.Request.Body,max);file,err:=c.FormFile("file");if err!=nil{fail(c,400,"validation","Выберите файл Excel",map[string]string{"file":"Поле обязательно"});return};if file.Size>max{fail(c,413,"file_too_large","Файл превышает допустимый размер");return};if !strings.EqualFold(filepath.Ext(file.Filename),".xlsx"){fail(c,422,"validation","Поддерживаются файлы .xlsx",map[string]string{"file":"Загрузите книгу Excel .xlsx"});return};f,err:=file.Open();if err!=nil{fail(c,400,"upload","Не удалось прочитать файл");return};defer f.Close();hash:=sha256.New();if _,err=io.Copy(hash,io.LimitReader(f,max+1));err!=nil{fail(c,400,"upload","Не удалось прочитать файл");return};sum:=hex.EncodeToString(hash.Sum(nil));var existing ImportBatch;if database.Where("file_sha256 = ?",sum).First(&existing).Error==nil{c.JSON(200,gin.H{"duplicate":true,"batch":batchDTO(existing),"message":"Этот файл уже загружен. Повторная загрузка не создаст дубликаты."});return};fail(c,503,"import_unavailable","Обработчик Excel пока не настроен; файл не принят и данные не изменены")}
type importIssue struct { ID string; BatchID string; Sheet string; Row int; Code string; Severity string; Message string; Raw datatypes.JSON; Candidates datatypes.JSON; AnimalID *string; Status string; Resolution datatypes.JSON }
func (importIssue) TableName()string{return "import_issues"}
func issueDTO(i importIssue)gin.H{raw:=map[string]any{};_ = json.Unmarshal(i.Raw,&raw);var candidates []any;_ = json.Unmarshal(i.Candidates,&candidates);var linked any;if i.AnimalID!=nil{var a Animal;if database.First(&a,"id=?",*i.AnimalID).Error==nil{linked=listItem(a)}};var resolution any;if len(i.Resolution)>0{var obj map[string]any;if json.Unmarshal(i.Resolution,&obj)==nil{resolution=obj["summary"]};if resolution==nil{resolution=string(i.Resolution)}};return gin.H{"id":i.ID,"batch_id":i.BatchID,"sheet":i.Sheet,"row":i.Row,"code":i.Code,"severity":i.Severity,"message":i.Message,"raw":raw,"candidates":candidates,"linked_animal":linked,"status":i.Status,"resolution":resolution}}
func issueCounts(c *gin.Context){var total int64;database.Model(&importIssue{}).Where("status='open'").Count(&total);type row struct{Sheet string;Count int64};var sheets []row;database.Model(&importIssue{}).Select("sheet,count(*) count").Where("status='open'").Group("sheet").Order("count DESC").Scan(&sheets);bySheet:=[]gin.H{};for _,r:=range sheets{bySheet=append(bySheet,gin.H{"sheet":r.Sheet,"count":r.Count})};type codeRow struct{Code string;Count int64};var codes []codeRow;database.Model(&importIssue{}).Select("code,count(*) count").Where("status='open'").Group("code").Order("count DESC").Scan(&codes);byCode:=[]gin.H{};for _,r:=range codes{byCode=append(byCode,gin.H{"code":r.Code,"title":gapTitle(r.Code),"count":r.Count})};c.JSON(200,gin.H{"total_open":total,"by_sheet":bySheet,"by_code":byCode})}
func issuesList(c *gin.Context){limit,offset:=parsePage(c);status:=c.DefaultQuery("status","open");q:=database.Model(&importIssue{});if status!="all"{q=q.Where("status=?",status)};if v:=c.Query("sheet");v!=""{q=q.Where("sheet=?",v)};if v:=c.Query("code");v!=""{q=q.Where("code=?",v)};var total int64;if q.Count(&total).Error!=nil{fail(c,500,"internal","Не удалось загрузить очередь разбора");return};var rows []importIssue;if q.Order("sheet,row,id").Limit(limit).Offset(offset).Find(&rows).Error!=nil{fail(c,500,"internal","Не удалось загрузить очередь разбора");return};items:=make([]gin.H,0,len(rows));for _,r:=range rows{items=append(items,issueDTO(r))};c.JSON(200,gin.H{"items":items,"total":total,"limit":limit,"offset":offset})}
func resolveIssue(c *gin.Context) {
	u,ok:=current(c);if !ok{return}
	var body struct{Action string `json:"action"`;AnimalID string `json:"animal_id"`;Value string `json:"value"`}
	if c.ShouldBindJSON(&body)!=nil{fail(c,400,"invalid_json","Некорректный JSON");return}
	var issue importIssue;if database.First(&issue,"id=?",c.Param("id")).Error!=nil{fail(c,404,"not_found","Запись для разбора не найдена");return}
	if issue.Status!="open"{fail(c,409,"already_resolved","Запись уже разобрана");return}
	if u.Role=="vet"&&issue.Sheet!="Ветжурнал"&&issue.Sheet!="Ветмероприятия"{fail(c,403,"forbidden","Ветврач разбирает только ветеринарные записи");return}
	var animal *Animal
	if body.Action=="link"{var a Animal;if database.First(&a,"id=? AND status='in_herd'",body.AnimalID).Error!=nil{fail(c,422,"validation","Выберите животное из стада",map[string]string{"animal_id":"Животное не найдено"});return};animal=&a;issue.AnimalID=&a.ID
	}else if body.Action=="set_inzh"{if issue.AnimalID==nil{fail(c,422,"validation","У записи нет животного для присвоения ИНЖ");return};var a Animal;if database.First(&a,"id=?",*issue.AnimalID).Error!=nil{fail(c,404,"not_found","Животное не найдено");return};animal=&a}
	value:="";if body.Action=="set_inzh"{value=strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(body.Value)," ",""));if strings.HasPrefix(value,"T"){value="KZ"+value};if !regexp.MustCompile(`^KZT\d{9}$`).MatchString(value){fail(c,422,"validation","Проверьте ИНЖ",map[string]string{"value":"Введите KZT и 9 цифр"});return}}
	var summary string;status:="resolved"
	switch body.Action{case "link":summary=fmt.Sprintf("Привязано к животному %s",animal.ID);case "set_inzh":summary="Присвоен ИНЖ "+value;case "accept":summary="Принято как есть";case "ignore":status="ignored";summary="Пропущено";case "create":fail(c,501,"not_implemented","Создание нового животного из записи пока не поддерживается");return;default:fail(c,422,"validation","Неизвестное действие");return}
	now:=time.Now();resolution,_:=json.Marshal(gin.H{"summary":summary,"action":body.Action,"animal_id":body.AnimalID})
	err:=database.Transaction(func(tx *gorm.DB)error{
		if body.Action=="set_inzh"{from:=businessDate();identifier:=Identifier{ID:uuid.NewString(),AnimalID:animal.ID,Kind:"inzh",Value:value,ValidFrom:&from};if err:=tx.Create(&identifier).Error;err!=nil{return err}}
		if body.Action=="link"&&issue.Sheet=="Ветжурнал"{if err:=tx.Model(&Event{}).Where("import_batch_id=? AND source_sheet=? AND source_row=? AND type='treatment'",issue.BatchID,issue.Sheet,issue.Row).Updates(map[string]any{"animal_id":animal.ID,"match_confidence":"manual"}).Error;err!=nil{return err}}
		if err:=tx.Model(&issue).Updates(map[string]any{"status":status,"animal_id":issue.AnimalID,"resolution":datatypes.JSON(resolution),"resolved_by":u.ID,"resolved_at":now}).Error;err!=nil{return err}
		if issue.AnimalID!=nil&&(body.Action=="link"||body.Action=="accept"||body.Action=="set_inzh"){if err:=tx.Exec("DELETE FROM animal_gaps WHERE animal_id=? AND code='unresolved_records'",*issue.AnimalID).Error;err!=nil{return err}}
		return tx.Create(&Audit{ID:uuid.NewString(),UserID:&u.ID,At:now,Entity:"import_issue",EntityID:issue.ID,AnimalID:issue.AnimalID,Action:"resolve",Summary:fmt.Sprintf("%s, строка %d: %s",issue.Sheet,issue.Row,summary)}).Error
	})
	if err!=nil{fail(c,409,"conflict","Не удалось сохранить решение; проверьте, не назначен ли этот ИНЖ другому животному");return}
	issue.Status=status;issue.Resolution=resolution;c.JSON(200,issueDTO(issue))
}

func usersList(c *gin.Context){var us []User;database.Order("full_name").Find(&us);out:=[]gin.H{};for _,u:=range us{out=append(out,userDTO(u))};c.JSON(200,out)}
func updateUser(c *gin.Context){actor,ok:=current(c);if !ok{return};var target User;if database.First(&target,"id = ?",c.Param("id")).Error!=nil{fail(c,404,"not_found","Пользователь не найден");return};var body struct{Active *bool `json:"active"`;Role *string `json:"role"`};if c.ShouldBindJSON(&body)!=nil{fail(c,400,"invalid_json","Некорректный JSON");return};if body.Active==nil&&body.Role==nil{fail(c,422,"validation","Нет полей для изменения");return};if target.ID==actor.ID&&body.Active!=nil&&!*body.Active{fail(c,422,"validation","Нельзя отключить свою учётную запись");return};if target.Role=="admin"&&actor.Role!="admin"{fail(c,403,"forbidden","Only an admin can change this account");return};if body.Role!=nil&&actor.Role!="admin"&&*body.Role=="admin"{fail(c,403,"forbidden","Only an admin can grant this role");return};if body.Role!=nil{if *body.Role!="zootech"&&*body.Role!="vet"&&*body.Role!="operator"&&*body.Role!="manager"&&*body.Role!="admin"{fail(c,422,"validation","Неизвестная роль",map[string]string{"role":"Выберите роль из списка"});return};target.Role=*body.Role};if body.Active!=nil{target.Active=*body.Active};if err:=database.Save(&target).Error;err!=nil{fail(c,500,"internal","Не удалось изменить пользователя");return};database.Create(&Audit{ID:uuid.NewString(),UserID:&actor.ID,At:time.Now(),Entity:"user",EntityID:target.ID,Action:"update",Summary:fmt.Sprintf("%s: обновлены права доступа",target.FullName)});c.JSON(200,userDTO(target))}
func auditList(c *gin.Context){limit,offset:=parsePage(c);var total int64;database.Model(&Audit{}).Count(&total);var rows []Audit;database.Order("at DESC,id DESC").Limit(limit).Offset(offset).Find(&rows);out:=[]gin.H{};for _,a:=range rows{var u User;database.Select("full_name,role").First(&u,"id = ?",a.UserID);out=append(out,gin.H{"id":a.ID,"at":a.At,"user":u.FullName,"role":u.Role,"entity":a.Entity,"entity_id":a.EntityID,"animal_id":a.AnimalID,"action":a.Action,"summary":a.Summary})};c.JSON(200,gin.H{"items":out,"total":total,"limit":limit,"offset":offset})}

func createPublicLink(c *gin.Context){u,ok:=current(c);if !ok{return};if _,ok=requireAnimal(c);!ok{return};buf:=make([]byte,16);if _,err:=rand.Read(buf);err!=nil{fail(c,500,"internal","Не удалось создать ссылку");return};token:=base64.RawURLEncoding.EncodeToString(buf);sum:=sha256.Sum256([]byte(token));hash:=hex.EncodeToString(sum[:]);aID:=c.Param("id");var old PublicLink;if database.Where("animal_id = ? AND revoked_at IS NULL",aID).First(&old).Error==nil{fail(c,409,"link_exists","Для животного уже выпущена ссылка; сначала отзовите её");return};ciphertext,err:=encryptPublicToken(token);if err!=nil{fail(c,500,"internal","Не удалось защитить ссылку");return};link:=PublicLink{ID:uuid.NewString(),AnimalID:aID,TokenHash:hash,TokenCiphertext:ciphertext,CreatedBy:u.ID,CreatedAt:time.Now()};if database.Create(&link).Error!=nil{fail(c,500,"internal","Не удалось сохранить ссылку");return};database.Create(&Audit{ID:uuid.NewString(),UserID:&u.ID,At:time.Now(),Entity:"public_link",EntityID:link.ID,AnimalID:&aID,Action:"create",Summary:"Выпущена публичная ссылка проверки"});c.JSON(201,gin.H{"token":token})}
func revokePublicLink(c *gin.Context){u,ok:=current(c);if !ok{return};now:=time.Now();res:=database.Model(&PublicLink{}).Where("animal_id = ? AND revoked_at IS NULL",c.Param("id")).Update("revoked_at",now);if res.Error!=nil{fail(c,500,"internal","Не удалось отозвать ссылку");return};if res.RowsAffected==0{fail(c,404,"not_found","Активная ссылка не найдена");return};aID:=c.Param("id");database.Create(&Audit{ID:uuid.NewString(),UserID:&u.ID,At:now,Entity:"public_link",EntityID:aID,AnimalID:&aID,Action:"delete",Summary:"Ссылка проверки отозвана"});c.JSON(200,gin.H{"ok":true})}
func publicVerify(c *gin.Context){token:=c.Param("token");sum:=sha256.Sum256([]byte(token));hash:=hex.EncodeToString(sum[:]);var link PublicLink;if database.Where("token_hash = ? AND revoked_at IS NULL",hash).First(&link).Error!=nil{fail(c,404,"not_found","Ссылка недействительна или отозвана");return};var a Animal;if database.First(&a,"id = ?",link.AnimalID).Error!=nil{fail(c,404,"not_found","Животное не найдено");return};item:=listItem(a);var damText,sireText any;if a.DamID!=nil{var dam Animal;if database.First(&dam,"id = ?",*a.DamID).Error==nil{di,_:=activeIdentifier(dam.ID,"inzh",businessDate());if di==""{di=fmt.Sprint("инв. № ",listItem(dam)["inv"])};damText=di;if dam.Name!=nil{damText=fmt.Sprint(di," · ",*dam.Name)}}};var procedures []gin.H;procedures=[]gin.H{};var es []Event;database.Where("animal_id = ? AND type='vet_procedure' AND event_date >= ? AND deleted_at IS NULL",a.ID,businessDate().AddDate(-1,0,0)).Order("event_date DESC").Find(&es);for _,e:=range es{p:=eventPayload(e);procedures=append(procedures,gin.H{"date":e.EventDate.Format("2006-01-02"),"procedure":p["procedure"],"result":p["result"],"batch_no":p["batch_no"]})};if a.SireBullID!=nil{var b struct{Name string;Code string};database.Table("bulls").Select("name,code").Where("id = ?",*a.SireBullID).Scan(&b);if b.Name!=""{sireText=fmt.Sprintf("%s (%s)",b.Name,b.Code)}};c.JSON(200,gin.H{"inzh":item["inzh"],"inv":item["inv"],"sex":a.Sex,"breed":item["breed"],"birth_date":asDate(a.BirthDate),"status":a.Status,"dam":damText,"sire":sireText,"procedures_12m":procedures,"generated_at":time.Now()})}




func reproStateDTO(animalID string) any {
 var latest Event
 inseminationErr:=database.Where("animal_id=? AND type='insemination' AND deleted_at IS NULL",animalID).Order("event_date DESC,created_at DESC").First(&latest).Error
 var latestCalving Event
 calvingErr:=database.Where("animal_id=? AND type='calving' AND deleted_at IS NULL",animalID).Order("event_date DESC,created_at DESC").First(&latestCalving).Error
 if calvingErr==nil&&(inseminationErr!=nil||latestCalving.EventDate.After(latest.EventDate)) {
  days:=int(businessDate().Sub(latestCalving.EventDate).Hours()/24);if days<0{days=0}
  return gin.H{"state":"open","since":latestCalving.EventDate.Format("2006-01-02"),"days":days,"expected_calving":nil,"attempts":0,"consecutive_open":0}
 }
 if inseminationErr!=nil{return nil}
 payload:=eventPayload(latest);state:="inseminated";since:=latest.EventDate;var expected any
 if result:=stringValue(payload["check_result"]);result=="pregnant"||result=="open"{state=result;if check:=eventDate(payload["check_date"]);check!=nil{since=*check}}
 if state=="pregnant"{calving:=latest.EventDate.AddDate(0,0,280);expected=calving.Format("2006-01-02")}
 var attempts int64;database.Model(&Event{}).Where("animal_id=? AND type='insemination' AND event_date>=? AND deleted_at IS NULL",animalID,latest.EventDate.AddDate(-1,0,0)).Count(&attempts)
	var recent []Event;database.Where("animal_id=? AND type='insemination' AND event_date>=? AND deleted_at IS NULL",animalID,latest.EventDate.AddDate(-1,0,0)).Order("event_date DESC,created_at DESC").Find(&recent);var openCount int64;for _,e:=range recent{if stringValue(eventPayload(e)["check_result"])!="open"{break};openCount++}
 days:=int(businessDate().Sub(since).Hours()/24);if days<0{days=0}
 return gin.H{"state":state,"since":since.Format("2006-01-02"),"days":days,"expected_calving":expected,"attempts":attempts,"consecutive_open":openCount}
}
func milkWithholdDTO(s AnimalState) any {if s.MilkWithholdUntil==nil||s.MilkWithholdUntil.Before(businessDate()){return nil};return gin.H{"until":s.MilkWithholdUntil.Format("2006-01-02"),"drug":s.MilkWithholdDrug,"diagnosis":s.MilkWithholdDiagnosis,"treatment_id":s.MilkWithholdTreatmentID}}
func lastMilkDTO(animalID string) any {var e Event;if database.Where("animal_id=? AND type='milk_test' AND deleted_at IS NULL",animalID).Order("event_date DESC,created_at DESC").First(&e).Error!=nil{return nil};p:=eventPayload(e);return gin.H{"date":e.EventDate.Format("2006-01-02"),"kg":p["milk_kg"],"scc_k":p["scc_k"]}}


func publicTokenAEAD() (cipher.AEAD,error) {
 key:=sha256.Sum256([]byte("boviid-public-link-v1:"+string(jwtSecret)))
 block,err:=aes.NewCipher(key[:]);if err!=nil{return nil,err};return cipher.NewGCM(block)
}
func encryptPublicToken(token string)([]byte,error){aead,err:=publicTokenAEAD();if err!=nil{return nil,err};nonce:=make([]byte,aead.NonceSize());if _,err=rand.Read(nonce);err!=nil{return nil,err};sealed:=aead.Seal(nil,nonce,[]byte(token),[]byte("boviid-public-link"));return append(nonce,sealed...),nil}
func decryptPublicToken(value []byte)(string,error){aead,err:=publicTokenAEAD();if err!=nil{return "",err};n:=aead.NonceSize();if len(value)<=n{return "",fmt.Errorf("invalid encrypted public token")};plain,err:=aead.Open(nil,value[:n],value[n:],[]byte("boviid-public-link"));if err!=nil{return "",err};return string(plain),nil}
