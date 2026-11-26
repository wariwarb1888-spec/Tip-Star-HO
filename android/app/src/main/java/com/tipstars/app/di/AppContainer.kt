package com.tipstars.app.di

import android.content.Context
import com.tipstars.app.BuildConfig
import com.tipstars.app.data.local.OfflineReadCache
import com.tipstars.app.data.local.SecureSessionStore
import com.tipstars.app.data.local.SessionTokenProvider
import com.tipstars.app.data.remote.TipstarsApiService
import com.tipstars.app.data.repository.TipstarsRepository
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.concurrent.TimeUnit

class AppContainer(context: Context) {

    val json: Json = Json {
        ignoreUnknownKeys = true
        coerceInputValues = true
        encodeDefaults = true
    }

    val sessionStore = SecureSessionStore(context)
    val offlineCache = OfflineReadCache(context, json)

    val apiService: TipstarsApiService = createApiService(
        baseUrl = BuildConfig.TIPSTARS_API_BASE_URL,
        tokenProvider = sessionStore,
        json = json
    )

    val repository = TipstarsRepository(
        api = apiService,
        sessionStore = sessionStore,
        offlineCache = offlineCache,
        json = json
    )

    companion object {
        fun createApiService(
            baseUrl: String,
            tokenProvider: SessionTokenProvider,
            json: Json = Json {
                ignoreUnknownKeys = true
                coerceInputValues = true
                encodeDefaults = true
            }
        ): TipstarsApiService {
            val logging = HttpLoggingInterceptor().apply {
                level = if (BuildConfig.DEBUG) {
                    HttpLoggingInterceptor.Level.BASIC
                } else {
                    HttpLoggingInterceptor.Level.NONE
                }
                redactHeader("Authorization")
            }

            val okHttp = OkHttpClient.Builder()
                .connectTimeout(20, TimeUnit.SECONDS)
                .readTimeout(25, TimeUnit.SECONDS)
                .writeTimeout(25, TimeUnit.SECONDS)
                .addInterceptor { chain ->
                    val original = chain.request()
                    val builder = original.newBuilder()
                        .header("Accept", "application/json")
                        .header("X-Tipstars-Client", "android/${BuildConfig.VERSION_NAME}")
                    val token = tokenProvider.getSessionToken()
                    if (!token.isNullOrBlank()) {
                        builder.header("Authorization", "Bearer $token")
                    }
                    chain.proceed(builder.build())
                }
                .addInterceptor(logging)
                .build()

            val normalizedBase = if (baseUrl.endsWith("/")) baseUrl else "$baseUrl/"

            return Retrofit.Builder()
                .baseUrl(normalizedBase)
                .client(okHttp)
                .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
                .build()
                .create(TipstarsApiService::class.java)
        }
    }
}
