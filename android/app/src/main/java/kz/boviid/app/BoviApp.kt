package kz.boviid.app

import android.app.Application
import android.content.Context
import kz.boviid.app.data.net.ApiClient
import kz.boviid.app.data.net.PersistentCookieJar
import kz.boviid.app.data.repo.AnimalRepository
import kz.boviid.app.data.repo.AuthRepository

class BoviApp : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }
}

class AppContainer(application: Application) {
    val cookieJar = PersistentCookieJar(application.getSharedPreferences("session", Context.MODE_PRIVATE))
    val api = ApiClient(application, cookieJar)
    val authRepository = AuthRepository(api)
    val animalRepository = AnimalRepository(api)
}
