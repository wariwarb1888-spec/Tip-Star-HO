package com.tipstars.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.tipstars.app.data.remote.*
import com.tipstars.app.data.repository.RepoResult
import com.tipstars.app.data.repository.TipstarsRepository
import com.tipstars.app.ui.components.*
import com.tipstars.app.ui.theme.*
import com.tipstars.app.ui.viewmodel.AppSessionUiState
import kotlinx.coroutines.launch

// 5. Home Screen
@Composable
fun HomeScreen(
    repository: TipstarsRepository,
    sessionState: AppSessionUiState,
    onOpenDiscover: () -> Unit,
    onOpenSearch: () -> Unit,
    onOpenCreator: (String) -> Unit,
    onOpenProject: (String) -> Unit,
    onOpenLogin: () -> Unit,
    onOpenRegister: () -> Unit,
    onOpenNotifications: () -> Unit,
    onOpenSupporterDashboard: () -> Unit,
    onOpenCreatorDashboard: () -> Unit,
    onOpenSupport: () -> Unit
) {
    var creators by remember { mutableStateOf<List<CreatorDto>>(emptyList()) }
    var projects by remember { mutableStateOf<List<ProjectWithCreatorDto>>(emptyList()) }
    var isLoading by remember { mutableStateOf(true) }
    var isOffline by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var refreshTrigger by remember { mutableIntStateOf(0) }

    LaunchedEffect(refreshTrigger) {
        isLoading = true
        errorMessage = null
        val cRes = repository.listCreators(tab = "featured")
        val pRes = repository.listProjects(tab = "trending")
        when {
            cRes is RepoResult.Success && pRes is RepoResult.Success -> {
                creators = cRes.data.creators
                projects = pRes.data.projects
                isOffline = cRes.fromOfflineCache || pRes.fromOfflineCache
            }
            cRes is RepoResult.Error -> errorMessage = cRes.message
            pRes is RepoResult.Error -> errorMessage = pRes.message
        }
        isLoading = false
    }

    Scaffold(
        topBar = {
            TipstarsTopBar(
                title = "TIPSTARS",
                actions = {
                    IconButton(onClick = onOpenSearch) {
                        Icon(Icons.Default.Search, contentDescription = "Search creators and projects")
                    }
                    IconButton(onClick = onOpenNotifications) {
                        Icon(Icons.Default.Notifications, contentDescription = "Notifications")
                    }
                }
            )
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier
                .padding(padding)
                .fillMaxSize()
                .background(TipstarsSurface),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            if (isOffline) {
                item { OfflineBanner() }
            }

            // Hero
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = TipstarsNavy)
                ) {
                    Column(
                        modifier = Modifier.padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Text(
                            text = "See a Build You Believe In? Tip It.",
                            style = MaterialTheme.typography.headlineMedium,
                            color = Color.White,
                            modifier = Modifier.semantics { heading() }
                        )
                        Text(
                            text = "Discover remarkable people, support meaningful work and help great ideas move forward.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = Color(0xFFCBD5E1)
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Button(
                                onClick = onOpenDiscover,
                                colors = ButtonDefaults.buttonColors(containerColor = TipstarsGreen)
                            ) {
                                Text("Discover Creators")
                            }
                            if (sessionState.currentUser == null) {
                                OutlinedButton(
                                    onClick = onOpenRegister,
                                    border = BorderStroke(1.dp, TipstarsLime)
                                ) {
                                    Text("Start Receiving Tips", color = TipstarsLime)
                                }
                            } else {
                                val isCreator = sessionState.currentUser.accountType == "creator"
                                OutlinedButton(
                                    onClick = if (isCreator) onOpenCreatorDashboard else onOpenSupporterDashboard,
                                    border = BorderStroke(1.dp, TipstarsLime)
                                ) {
                                    Text(if (isCreator) "Creator Hub" else "My Support", color = TipstarsLime)
                                }
                            }
                        }
                    }
                }
            }

            if (sessionState.currentUser == null) {
                item {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Have an account?", style = MaterialTheme.typography.bodyMedium, color = TipstarsTextMuted)
                        TextButton(onClick = onOpenLogin) {
                            Text("Sign In", color = TipstarsNavy, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }

            if (isLoading) {
                item { LoadingStateBox() }
            } else if (errorMessage != null) {
                item { ErrorRetryCard(message = errorMessage!!) { refreshTrigger++ } }
            } else {
                item {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            "Featured Creators",
                            style = MaterialTheme.typography.titleLarge,
                            color = TipstarsNavy,
                            modifier = Modifier.semantics { heading() }
                        )
                        TextButton(onClick = onOpenDiscover) { Text("See all") }
                    }
                }
                item {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        items(creators, key = { it.username }) { creator ->
                            CreatorCardCompact(creator = creator, onClick = { onOpenCreator(creator.username) })
                        }
                    }
                }

                item {
                    Text(
                        "Trending Projects",
                        style = MaterialTheme.typography.titleLarge,
                        color = TipstarsNavy,
                        modifier = Modifier.semantics { heading() }
                    )
                }
                items(projects, key = { it.project.slug }) { item ->
                    ProjectSummaryCard(
                        project = item.project,
                        creatorName = item.creator?.displayName ?: "@${item.project.creatorUsername}",
                        onClick = { onOpenProject(item.project.slug) }
                    )
                }
            }

            item {
                OutlinedButton(onClick = onOpenSupport, modifier = Modifier.fillMaxWidth()) {
                    Icon(Icons.Default.HelpOutline, contentDescription = null)
                    Spacer(Modifier.width(8.dp))
                    Text("Help, FAQ & Platform Support")
                }
            }
        }
    }
}

@Composable
private fun CreatorCardCompact(creator: CreatorDto, onClick: () -> Unit) {
    Card(
        modifier = Modifier
            .width(230.dp)
            .clickable(onClick = onClick),
        colors = CardDefaults.cardColors(containerColor = TipstarsCard),
        border = BorderStroke(1.dp, TipstarsBorder)
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                AvatarImage(url = creator.avatarUrl, displayName = creator.displayName, sizeDp = 44)
                Column {
                    Text(creator.displayName, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text("@${creator.username}", style = MaterialTheme.typography.labelMedium, color = TipstarsTextMuted)
                }
            }
            Text(creator.bio, style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(
                text = listOfNotNull(creator.category.replaceFirstChar { it.uppercase() }, creator.country).joinToString(" · "),
                style = MaterialTheme.typography.labelMedium,
                color = TipstarsGreen
            )
        }
    }
}

@Composable
private fun ProjectSummaryCard(
    project: ProjectDto,
    creatorName: String,
    onClick: () -> Unit
) {
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
        colors = CardDefaults.cardColors(containerColor = TipstarsCard),
        border = BorderStroke(1.dp, TipstarsBorder)
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(project.title, style = MaterialTheme.typography.titleMedium, color = TipstarsNavy)
            Text(
                text = "$creatorName · ${project.category.replaceFirstChar { it.uppercase() }}",
                style = MaterialTheme.typography.labelMedium,
                color = TipstarsGreen
            )
            Text(project.summary, style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

// 6. Discover Creators Screen
@Composable
fun DiscoverCreatorsScreen(
    repository: TipstarsRepository,
    sessionState: AppSessionUiState,
    onOpenCreator: (String) -> Unit,
    onOpenSearch: () -> Unit,
    onBack: () -> Unit
) {
    var selectedTab by remember { mutableStateOf("all") }
    var selectedCategory by remember { mutableStateOf("all") }
    var creators by remember { mutableStateOf<List<CreatorDto>>(emptyList()) }
    var isLoading by remember { mutableStateOf(true) }
    var isOffline by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var reloadKey by remember { mutableIntStateOf(0) }

    LaunchedEffect(selectedTab, selectedCategory, reloadKey) {
        isLoading = true
        errorMessage = null
        when (val res = repository.listCreators(
            tab = if (selectedTab == "all") null else selectedTab,
            category = if (selectedCategory == "all") null else selectedCategory
        )) {
            is RepoResult.Success -> {
                creators = res.data.creators
                isOffline = res.fromOfflineCache
            }
            is RepoResult.Error -> errorMessage = res.message
        }
        isLoading = false
    }

    Scaffold(
        topBar = {
            TipstarsTopBar(
                title = "Discover Creators",
                canNavigateBack = true,
                onBack = onBack,
                actions = {
                    IconButton(onClick = onOpenSearch) {
                        Icon(Icons.Default.Search, contentDescription = "Search")
                    }
                }
            )
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier
                .padding(padding)
                .fillMaxSize()
                .background(TipstarsSurface),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (isOffline) item { OfflineBanner() }

            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val tabs = listOf("all" to "All", "featured" to "Featured", "trending" to "Trending", "recently-supported" to "Recently Supported")
                    items(tabs) { (id, label) ->
                        FilterChip(
                            selected = selectedTab == id,
                            onClick = { selectedTab = id },
                            label = { Text(label) }
                        )
                    }
                }
            }

            if (sessionState.categories.isNotEmpty()) {
                item {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        item {
                            FilterChip(
                                selected = selectedCategory == "all",
                                onClick = { selectedCategory = "all" },
                                label = { Text("All Categories") }
                            )
                        }
                        items(sessionState.categories, key = { it.slug }) { cat ->
                            FilterChip(
                                selected = selectedCategory == cat.slug,
                                onClick = { selectedCategory = cat.slug },
                                label = { Text(cat.name) }
                            )
                        }
                    }
                }
            }

            if (isLoading) {
                item { LoadingStateBox() }
            } else if (errorMessage != null) {
                item { ErrorRetryCard(errorMessage!!) { reloadKey++ } }
            } else if (creators.isEmpty()) {
                item {
                    Text("No creators matched your filter.", color = TipstarsTextMuted)
                }
            } else {
                items(creators, key = { it.username }) { creator ->
                    Card(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onOpenCreator(creator.username) },
                        colors = CardDefaults.cardColors(containerColor = TipstarsCard),
                        border = BorderStroke(1.dp, TipstarsBorder)
                    ) {
                        Row(
                            modifier = Modifier.padding(14.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            AvatarImage(creator.avatarUrl, creator.displayName, sizeDp = 52)
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(creator.displayName, style = MaterialTheme.typography.titleMedium)
                                Text(
                                    text = "@${creator.username} · ${creator.country ?: "Global"}",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = TipstarsTextMuted
                                )
                                Text(creator.bio, style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
            }
        }
    }
}

// 7. Search Screen
@Composable
fun SearchScreen(
    repository: TipstarsRepository,
    onOpenCreator: (String) -> Unit,
    onOpenProject: (String) -> Unit,
    onBack: () -> Unit
) {
    var query by remember { mutableStateOf("") }
    var creators by remember { mutableStateOf<List<CreatorDto>>(emptyList()) }
    var projects by remember { mutableStateOf<List<ProjectWithCreatorDto>>(emptyList()) }
    var isLoading by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(query) {
        isLoading = true
        errorMessage = null
        val q = query.trim().ifBlank { null }
        val cRes = repository.listCreators(search = q)
        val pRes = repository.listProjects(search = q)
        if (cRes is RepoResult.Success) creators = cRes.data.creators
        if (pRes is RepoResult.Success) projects = pRes.data.projects
        if (cRes is RepoResult.Error && pRes is RepoResult.Error) errorMessage = cRes.message
        isLoading = false
    }

    Scaffold(
        topBar = { TipstarsTopBar(title = "Search TIPSTARS", canNavigateBack = true, onBack = onBack) }
    ) { padding ->
        Column(
            modifier = Modifier
                .padding(padding)
                .fillMaxSize()
                .background(TipstarsSurface)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                label = { Text("Search creators, skills, projects, or locations") },
                leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true
            )

            if (isLoading) {
                LoadingStateBox("Searching...")
            } else if (errorMessage != null) {
                ErrorRetryCard(errorMessage!!) { query = query }
            } else {
                LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (creators.isNotEmpty()) {
                        item { Text("Creators (${creators.size})", style = MaterialTheme.typography.titleMedium, color = TipstarsNavy) }
                        items(creators, key = { "c_${it.username}" }) { c ->
                            ListItem(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(TipstarsCard)
                                    .clickable { onOpenCreator(c.username) },
                                leadingContent = { AvatarImage(c.avatarUrl, c.displayName, 40) },
                                headlineContent = { Text(c.displayName) },
                                supportingContent = { Text("@${c.username} · ${c.category}") }
                            )
                        }
                    }
                    if (projects.isNotEmpty()) {
                        item { Text("Projects (${projects.size})", style = MaterialTheme.typography.titleMedium, color = TipstarsNavy) }
                        items(projects, key = { "p_${it.project.slug}" }) { p ->
                            ListItem(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(TipstarsCard)
                                    .clickable { onOpenProject(p.project.slug) },
                                headlineContent = { Text(p.project.title) },
                                supportingContent = { Text("by @${p.project.creatorUsername} · ${p.project.summary}", maxLines = 1, overflow = TextOverflow.Ellipsis) }
                            )
                        }
                    }
                }
            }
        }
    }
}

// 8. Creator Profile Screen
@Composable
fun CreatorProfileScreen(
    username: String,
    repository: TipstarsRepository,
    sessionState: AppSessionUiState,
    onSendTip: (String) -> Unit,
    onOpenProject: (String) -> Unit,
    onReportCreator: (String) -> Unit,
    onBack: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var detail by remember { mutableStateOf<CreatorDetailResponseDto?>(null) }
    var isSaved by remember { mutableStateOf(false) }
    var isLoading by remember { mutableStateOf(true) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var reloadKey by remember { mutableIntStateOf(0) }

    LaunchedEffect(username, reloadKey) {
        isLoading = true
        errorMessage = null
        when (val res = repository.getCreatorDetail(username)) {
            is RepoResult.Success -> detail = res.data
            is RepoResult.Error -> errorMessage = res.message
        }
        isLoading = false
    }

    Scaffold(
        topBar = {
            TipstarsTopBar(
                title = "@${username.removePrefix("@")}",
                canNavigateBack = true,
                onBack = onBack,
                actions = {
                    if (sessionState.currentUser != null) {
                        IconButton(onClick = {
                            scope.launch {
                                val next = !isSaved
                                if (repository.saveCreator(username, next) is RepoResult.Success) {
                                    isSaved = next
                                }
                            }
                        }) {
                            Icon(
                                imageVector = if (isSaved) Icons.Default.Bookmark else Icons.Default.BookmarkBorder,
                                contentDescription = if (isSaved) "Remove saved creator" else "Save creator"
                            )
                        }
                    }
                }
            )
        }
    ) { padding ->
        if (isLoading) {
            Box(Modifier.padding(padding)) { LoadingStateBox() }
        } else if (errorMessage != null || detail == null) {
            Box(Modifier.padding(padding).padding(16.dp)) {
                ErrorRetryCard(errorMessage ?: "Creator not found") { reloadKey++ }
            }
        } else {
            val creator = detail!!.creator
            LazyColumn(
                modifier = Modifier
                    .padding(padding)
                    .fillMaxSize()
                    .background(TipstarsSurface),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                item {
                    Card(
                        colors = CardDefaults.cardColors(containerColor = TipstarsCard),
                        border = BorderStroke(1.dp, TipstarsBorder)
                    ) {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                                AvatarImage(creator.avatarUrl, creator.displayName, sizeDp = 64)
                                Column {
                                    Text(creator.displayName, style = MaterialTheme.typography.headlineMedium, color = TipstarsNavy)
                                    Text("@${creator.username}", style = MaterialTheme.typography.bodyMedium, color = TipstarsTextMuted)
                                    Text(
                                        listOfNotNull(creator.category, creator.location, creator.country).joinToString(" · "),
                                        style = MaterialTheme.typography.labelMedium,
                                        color = TipstarsGreen
                                    )
                                }
                            }
                            Text(creator.bio, style = MaterialTheme.typography.bodyLarge)
                            creator.supportMessage?.let { msg ->
                                Surface(color = TipstarsSuccessBg, shape = RoundedCornerShape(8.dp)) {
                                    Text(msg, modifier = Modifier.padding(10.dp), style = MaterialTheme.typography.bodyMedium, color = TipstarsGreenDark)
                                }
                            }
                            Button(
                                onClick = { onSendTip(creator.username) },
                                enabled = creator.supportEnabled,
                                modifier = Modifier.fillMaxWidth(),
                                colors = ButtonDefaults.buttonColors(containerColor = TipstarsGreen)
                            ) {
                                Icon(Icons.Default.Favorite, contentDescription = null)
                                Spacer(Modifier.width(8.dp))
                                Text(if (creator.supportEnabled) "Send a Tip" else "Support Currently Paused")
                            }
                            TextButton(onClick = { onReportCreator(creator.username) }) {
                                Text("Report profile", color = TipstarsTextMuted)
                            }
                        }
                    }
                }

                if (detail!!.projects.isNotEmpty()) {
                    item {
                        Text("Published Projects", style = MaterialTheme.typography.titleLarge, color = TipstarsNavy)
                    }
                    items(detail!!.projects, key = { it.slug }) { project ->
                        ProjectSummaryCard(
                            project = project,
                            creatorName = creator.displayName,
                            onClick = { onOpenProject(project.slug) }
                        )
                    }
                }

                if (detail!!.recentPublicSupport.isNotEmpty()) {
                    item {
                        Text("Recent Public Support", style = MaterialTheme.typography.titleLarge, color = TipstarsNavy)
                    }
                    items(detail!!.recentPublicSupport, key = { it.id }) { s ->
                        Card(
                            colors = CardDefaults.cardColors(containerColor = TipstarsCard),
                            border = BorderStroke(1.dp, TipstarsBorder)
                        ) {
                            Column(Modifier.padding(12.dp)) {
                                Text(s.supporterName, style = MaterialTheme.typography.titleMedium)
                                Text(s.note, style = MaterialTheme.typography.bodyMedium, color = TipstarsTextMuted)
                            }
                        }
                    }
                }
            }
        }
    }
}

// 9. Project Details Screen
@Composable
fun ProjectDetailsScreen(
    slug: String,
    repository: TipstarsRepository,
    onSendTip: (username: String, projectSlug: String) -> Unit,
    onOpenCreator: (String) -> Unit,
    onBack: () -> Unit
) {
    var data by remember { mutableStateOf<ProjectWithCreatorDto?>(null) }
    var isLoading by remember { mutableStateOf(true) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var reloadKey by remember { mutableIntStateOf(0) }

    LaunchedEffect(slug, reloadKey) {
        isLoading = true
        errorMessage = null
        when (val res = repository.getProjectDetail(slug)) {
            is RepoResult.Success -> data = res.data
            is RepoResult.Error -> errorMessage = res.message
        }
        isLoading = false
    }

    Scaffold(
        topBar = { TipstarsTopBar(title = data?.project?.title ?: "Project", canNavigateBack = true, onBack = onBack) }
    ) { padding ->
        if (isLoading) {
            Box(Modifier.padding(padding)) { LoadingStateBox() }
        } else if (errorMessage != null || data == null) {
            Box(Modifier.padding(padding).padding(16.dp)) {
                ErrorRetryCard(errorMessage ?: "Project not found") { reloadKey++ }
            }
        } else {
            val project = data!!.project
            val creator = data!!.creator
            LazyColumn(
                modifier = Modifier
                    .padding(padding)
                    .fillMaxSize()
                    .background(TipstarsSurface),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                if (project.images.isNotEmpty()) {
                    item {
                        val imgUrl = resolveMediaUrl(project.images.first())
                        if (imgUrl != null) {
                            AsyncImage(
                                model = imgUrl,
                                contentDescription = "${project.title} preview image",
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(190.dp)
                                    .clip(RoundedCornerShape(12.dp)),
                                contentScale = ContentScale.Crop
                            )
                        }
                    }
                }

                item {
                    Card(
                        colors = CardDefaults.cardColors(containerColor = TipstarsCard),
                        border = BorderStroke(1.dp, TipstarsBorder)
                    ) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text(project.title, style = MaterialTheme.typography.headlineMedium, color = TipstarsNavy)
                            Text(
                                "${project.category} · Status: ${project.status}",
                                style = MaterialTheme.typography.labelMedium,
                                color = TipstarsGreen
                            )
                            Text(project.description, style = MaterialTheme.typography.bodyLarge)
                            if (creator != null) {
                                TextButton(onClick = { onOpenCreator(creator.username) }) {
                                    Text("Built by ${creator.displayName} (@${creator.username})")
                                }
                            }
                            Button(
                                onClick = { onSendTip(project.creatorUsername, project.slug) },
                                modifier = Modifier.fillMaxWidth(),
                                colors = ButtonDefaults.buttonColors(containerColor = TipstarsGreen)
                            ) {
                                Text("Support This Project")
                            }
                        }
                    }
                }

                if (project.updates.isNotEmpty()) {
                    item {
                        Text("Project Updates", style = MaterialTheme.typography.titleLarge, color = TipstarsNavy)
                    }
                    items(project.updates, key = { it.id }) { upd ->
                        Card(
                            colors = CardDefaults.cardColors(containerColor = TipstarsCard),
                            border = BorderStroke(1.dp, TipstarsBorder)
                        ) {
                            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(upd.title, style = MaterialTheme.typography.titleMedium)
                                Text(upd.body, style = MaterialTheme.typography.bodyMedium)
                            }
                        }
                    }
                }
            }
        }
    }
}
