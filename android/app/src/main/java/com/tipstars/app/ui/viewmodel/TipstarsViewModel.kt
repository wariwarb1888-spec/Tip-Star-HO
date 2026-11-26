package com.tipstars.app.ui.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.tipstars.app.data.remote.*
import com.tipstars.app.data.repository.RepoResult
import com.tipstars.app.data.repository.TipstarsRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class AppSessionUiState(
    val isBootstrapping: Boolean = true,
    val bootstrapError: String? = null,
    val currentUser: UserDto? = null,
    val defaultCurrency: String = "NGN",
    val currencies: List<CurrencyConfigDto> = emptyList(),
    val providers: List<ProviderCapabilityDto> = emptyList(),
    val categories: List<CategoryDto> = emptyList(),
    val onboardingDone: Boolean = false,
    val hasSavedToken: Boolean = false,
    val biometricEnabled: Boolean = false,
    val biometricUnlocked: Boolean = false,
    val unreadNotifications: Int = 0
)

class TipstarsSessionViewModel(
    private val repository: TipstarsRepository
) : ViewModel() {

    private val _state = MutableStateFlow(
        AppSessionUiState(
            onboardingDone = repository.isOnboardingDone(),
            hasSavedToken = repository.hasSavedSession(),
            biometricEnabled = repository.isBiometricEnabled()
        )
    )
    val state: StateFlow<AppSessionUiState> = _state.asStateFlow()

    init {
        refreshBootstrap()
    }

    fun refreshBootstrap() {
        viewModelScope.launch {
            _state.update { it.copy(isBootstrapping = true, bootstrapError = null) }
            when (val res = repository.bootstrap()) {
                is RepoResult.Success -> {
                    val b = res.data
                    _state.update {
                        it.copy(
                            isBootstrapping = false,
                            currentUser = b.currentUser,
                            defaultCurrency = b.defaultCurrency,
                            currencies = b.currencies,
                            providers = b.providers,
                            categories = b.categories,
                            hasSavedToken = repository.hasSavedSession(),
                            onboardingDone = repository.isOnboardingDone(),
                            biometricEnabled = repository.isBiometricEnabled()
                        )
                    }
                    if (b.currentUser != null) {
                        repository.registerPushDevice()
                    }
                }
                is RepoResult.Error -> {
                    _state.update {
                        it.copy(
                            isBootstrapping = false,
                            bootstrapError = res.message
                        )
                    }
                }
            }
        }
    }

    fun markOnboardingDone() {
        repository.completeOnboarding()
        _state.update { it.copy(onboardingDone = true) }
    }

    fun onAuthenticated(user: UserDto?) {
        _state.update {
            it.copy(
                currentUser = user,
                hasSavedToken = true,
                biometricUnlocked = true
            )
        }
    }

    fun markBiometricUnlocked() {
        _state.update { it.copy(biometricUnlocked = true) }
    }

    fun setBiometricEnabled(enabled: Boolean) {
        repository.setBiometricEnabled(enabled)
        _state.update { it.copy(biometricEnabled = enabled) }
    }

    fun updateUser(user: UserDto) {
        _state.update { it.copy(currentUser = user) }
    }

    fun updateUnreadNotifications(count: Int) {
        _state.update { it.copy(unreadNotifications = count) }
    }

    fun logout(onComplete: () -> Unit = {}) {
        viewModelScope.launch {
            repository.logout()
            _state.update {
                it.copy(
                    currentUser = null,
                    hasSavedToken = false,
                    biometricUnlocked = false,
                    unreadNotifications = 0
                )
            }
            onComplete()
        }
    }

    class Factory(private val repository: TipstarsRepository) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return TipstarsSessionViewModel(repository) as T
        }
    }
}
