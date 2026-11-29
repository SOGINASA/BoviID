package kz.boviid.app.data.net

import kz.boviid.app.data.model.*
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

interface ApiService {
    @POST("auth/login") suspend fun login(@Body body: LoginBody): Response<Me>
    @GET("auth/me") suspend fun me(): Response<Me>
    @POST("auth/logout") suspend fun logout(): Response<SimpleOk>
    @GET("auth/demo-accounts") suspend fun demoAccounts(): Response<List<DemoAccount>>
    @GET("today") suspend fun today(): Response<Today>
    @GET("animals") suspend fun animals(@Query("status") status: String = "in_herd", @Query("sex") sex: String? = null, @Query("limit") limit: Int = 50, @Query("offset") offset: Int = 0, @Query("milk_withhold") milkWithhold: Int? = null, @Query("alarm") alarm: Int? = null, @Query("gaps") gaps: Int? = null): Response<Page<AnimalListItem>>
    @GET("search") suspend fun search(@Query("q") query: String): Response<List<SearchHit>>
    @GET("scan/resolve") suspend fun resolve(@Query("code") code: String): Response<ScanResolved>
    @GET("animals/{id}") suspend fun animal(@Path("id") id: String): Response<AnimalDetail>
    @GET("animals/{id}/timeline") suspend fun timeline(@Path("id") id: String): Response<List<TimelineEvent>>
    @GET("animals/{id}/lactations") suspend fun lactations(@Path("id") id: String): Response<List<Lactation>>
    @GET("animals/{id}/reproduction") suspend fun reproduction(@Path("id") id: String): Response<Reproduction>
    @GET("animals/{id}/health") suspend fun health(@Path("id") id: String): Response<Health>
    @GET("animals/{id}/movements") suspend fun movements(@Path("id") id: String): Response<List<Movement>>
    @GET("animals/{id}/offspring") suspend fun offspring(@Path("id") id: String): Response<List<Offspring>>
    @GET("animals/{id}/certificate") suspend fun certificate(@Path("id") id: String): Response<Certificate>
    @POST("animals/{id}/public-link") suspend fun createPublicLink(@Path("id") id: String): Response<PublicLink>
    @DELETE("animals/{id}/public-link") suspend fun revokePublicLink(@Path("id") id: String): Response<SimpleOk>
    @GET("dictionaries") suspend fun dictionaries(): Response<Dictionaries>
    @POST("animals/{id}/treatments") suspend fun treatment(@Path("id") id: String, @Body body: EventPayload): Response<EventCreated>
    @POST("animals/{id}/inseminations") suspend fun insemination(@Path("id") id: String, @Body body: EventPayload): Response<EventCreated>
    @POST("animals/{id}/pregnancy-checks") suspend fun pregnancyCheck(@Path("id") id: String, @Body body: EventPayload): Response<EventCreated>
    @POST("animals/{id}/calvings") suspend fun calving(@Path("id") id: String, @Body body: EventPayload): Response<EventCreated>
    @POST("animals/{id}/movements") suspend fun movement(@Path("id") id: String, @Body body: EventPayload): Response<EventCreated>
    @POST("animals/{id}/disposal") suspend fun disposal(@Path("id") id: String, @Body body: EventPayload): Response<EventCreated>
    @DELETE("events/{id}") suspend fun undoEvent(@Path("id") id: String): Response<SimpleOk>
}
