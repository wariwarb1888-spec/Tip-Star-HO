package com.tipstars.app

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import com.tipstars.app.ui.components.ErrorRetryCard
import com.tipstars.app.ui.components.OfflineBanner
import com.tipstars.app.ui.screens.OnboardingScreen
import com.tipstars.app.ui.theme.TipstarsTheme
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class TipstarsComposeUiTest {

    @get:Rule
    val composeRule = createComposeRule()

    @Test
    fun onboardingDisplaysBrandHeadlineAndAdvancesThroughSteps() {
        var completed = false
        composeRule.setContent {
            TipstarsTheme {
                OnboardingScreen(
                    onFinishOnboarding = { completed = true },
                    onSignIn = {}
                )
            }
        }

        composeRule.onNodeWithText("See a Build You Believe In? Tip It.").assertIsDisplayed()
        composeRule.onNodeWithText("Continue").performClick()
        composeRule.onNodeWithText("Every Tip Verified Server-Side").assertIsDisplayed()
        composeRule.onNodeWithText("Skip").performClick()
        assertTrue(completed)
    }

    @Test
    fun errorRetryAndOfflineBannerRenderAccessibleRecoveryActions() {
        var retried = false
        composeRule.setContent {
            TipstarsTheme {
                OfflineBanner()
                ErrorRetryCard(message = "Network unavailable") {
                    retried = true
                }
            }
        }

        composeRule.onNodeWithText("Network unavailable").assertIsDisplayed()
        composeRule.onNodeWithText("Retry").performClick()
        assertTrue(retried)
    }
}
