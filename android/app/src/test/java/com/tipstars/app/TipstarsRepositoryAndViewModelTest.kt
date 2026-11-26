package com.tipstars.app

import com.tipstars.app.data.local.OfflineReadCache
import com.tipstars.app.data.local.SessionTokenProvider
import com.tipstars.app.data.remote.*
import com.tipstars.app.di.AppContainer
import com.tipstars.app.ui.components.formatMinorAmount
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import java.io.File
import java.nio.file.Files

class TipstarsRepositoryAndViewModelTest {

    private lateinit var server: MockWebServer
    private lateinit var tempDir: File
    private val json = Json {
        ignoreUnknownKeys = true
        coerceInputValues = true
    }

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        tempDir = Files.createTempDirectory("tipstars-android-test").toFile()
    }

    @After
    fun tearDown() {
        server.shutdown()
        tempDir.deleteRecursively()
    }

    @Test
    fun bootstrapLoadsNgnDefaultAndModularProviders() = runTest {
        server.enqueue(
            MockResponse().setBody(
                """
                {
                  "platform": "tipstars_mobile",
                  "defaultCurrency": "NGN",
                  "currencies": [
                    { "code": "NGN", "name": "Nigerian Naira", "symbol": "₦", "minorUnitsPerMajor": 100, "isInitialDefault": true, "isEnabled": true },
                    { "code": "USD", "name": "US Dollar", "symbol": "$", "minorUnitsPerMajor": 100, "isInitialDefault": false, "isEnabled": true }
                  ],
                  "providers": [
                    { "id": "simulated_test", "displayName": "TIPSTARS Simulated Test", "mode": "TEST", "liveEnabled": false },
                    { "id": "paystack", "displayName": "Paystack", "mode": "TEST", "liveEnabled": false }
                  ]
                }
                """.trimIndent()
            )
        )

        val api = AppContainer.createApiService(
            baseUrl = server.url("/").toString(),
            tokenProvider = object : SessionTokenProvider {
                override fun getSessionToken(): String? = null
            },
            json = json
        )

        val bootstrap = api.getMobileBootstrap()
        assertEquals("NGN", bootstrap.defaultCurrency)
        assertEquals(2, bootstrap.currencies.size)
        assertTrue(bootstrap.currencies.first().isInitialDefault)
        assertEquals("paystack", bootstrap.providers[1].id)
    }

    @Test
    fun tipQuotePreservesOriginalNgnCurrencyWithExplicitConversionDisclosure() = runTest {
        server.enqueue(
            MockResponse().setBody(
                """
                {
                  "breakdown": {
                    "currency": "NGN",
                    "grossAmountMinor": 500000,
                    "providerFeeMinor": 10000,
                    "platformCommissionMinor": 25000,
                    "taxMinor": 0,
                    "creatorNetMinor": 465000,
                    "provider": "simulated_test",
                    "conversionPreview": {
                      "chargeCurrency": "NGN",
                      "referenceCurrency": "USD",
                      "conversionRate": 0.000625,
                      "conversionFeeBps": 150,
                      "conversionFeeMinor": 7500,
                      "convertedGrossMinor": 313,
                      "finalChargeMinor": 507500
                    }
                  }
                }
                """.trimIndent()
            )
        )

        val api = AppContainer.createApiService(
            baseUrl = server.url("/").toString(),
            tokenProvider = object : SessionTokenProvider {
                override fun getSessionToken(): String? = "bearer-test-token"
            },
            json = json
        )

        val quote = api.getTipQuote(
            TipQuoteRequestDto(
                creatorUsername = "chidi",
                currency = "NGN",
                grossAmountMinor = 500000,
                provider = "simulated_test",
                referenceCurrency = "USD"
            )
        )

        val recorded = server.takeRequest()
        assertEquals("Bearer bearer-test-token", recorded.getHeader("Authorization"))
        assertEquals("NGN", quote.breakdown.currency)
        assertEquals(465000L, quote.breakdown.creatorNetMinor)
        assertEquals(507500L, quote.breakdown.conversionPreview?.finalChargeMinor)
        assertEquals("USD", quote.breakdown.conversionPreview?.referenceCurrency)
    }

    @Test
    fun offlineReadCacheStoresDiscoveryOnlyAndFormatsNgnProperly() {
        val cache = OfflineReadCache(tempDir, json)
        cache.saveCreators(
            listOf(
                CreatorDto(
                    username = "ada_dev",
                    displayName = "Ada Dev",
                    bio = "Open source builder",
                    country = "Nigeria"
                )
            )
        )
        val cached = cache.readCreators()
        assertEquals(1, cached.size)
        assertEquals("ada_dev", cached.first().username)
        assertEquals("₦5,000.00 NGN", formatMinorAmount(500000, "NGN"))
    }

    @Test
    fun creatorDetailDeserializesStructuredPortfolioItems() = runTest {
        server.enqueue(
            MockResponse().setBody(
                """
                {
                  "creator": {
                    "id": "cr-1",
                    "username": "ada_dev",
                    "displayName": "Ada Dev",
                    "bio": "Open source builder",
                    "portfolio": [
                      {
                        "id": "pf-1",
                        "title": "Grid Monitor",
                        "summary": "Solar telemetry toolkit",
                        "url": "https://example.org/grid"
                      }
                    ]
                  },
                  "projects": [],
                  "recentPublicSupport": []
                }
                """.trimIndent()
            )
        )

        val api = AppContainer.createApiService(
            baseUrl = server.url("/").toString(),
            tokenProvider = object : SessionTokenProvider {
                override fun getSessionToken(): String? = null
            },
            json = json
        )

        val detail = api.getCreatorDetail("ada_dev")
        assertEquals(1, detail.creator.portfolio.size)
        assertEquals("Grid Monitor", detail.creator.portfolio.first().title)
        assertEquals("https://example.org/grid", detail.creator.portfolio.first().url)
    }
}
