package com.tipstars.app

import android.app.Application
import com.tipstars.app.di.AppContainer

class TipstarsApp : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(applicationContext)
    }
}
