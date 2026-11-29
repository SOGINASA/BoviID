@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package kz.boviid.app.ui

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatDelegate
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.core.content.PermissionChecker
import androidx.core.os.LocaleListCompat
import androidx.navigation.NavHostController
import androidx.navigation.compose.*
import kz.boviid.app.AppContainer
import kz.boviid.app.BuildConfig
import kz.boviid.app.R
import kz.boviid.app.data.model.*
import kz.boviid.app.ui.theme.BoviColors
import kz.boviid.app.ui.theme.BoviFonts
import kz.boviid.app.util.farmDate
import kz.boviid.app.util.roleLabel
import kz.boviid.app.util.stateLabel
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.first
import java.text.SimpleDateFormat
import java.util.Locale
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter

@Composable
fun BoviRoot(vm: AppViewModel, container: AppContainer) {
    val state by vm.state.collectAsState()
    val nav = rememberNavController()
    val snackbarHostState = remember { SnackbarHostState() }
    val undoLabel = stringResource(R.string.undo)
    val noConnectionText = stringResource(R.string.no_connection)
    val expiredText = stringResource(R.string.session_expired)
    val foundText = stringResource(R.string.scan_found)
    val savedText = stringResource(R.string.settings_saved)
    val undoneText = stringResource(R.string.event_undone)
    val backStack by nav.currentBackStackEntryAsState()
    val route = backStack?.destination?.route
    LaunchedEffect(Unit) { vm.initialize() }
    LaunchedEffect(container) {
        container.api.sessionExpired.collectLatest {
            vm.onSessionExpired()
            nav.navigate("login") { popUpTo(nav.graph.id) { inclusive = true }; launchSingleTop = true }
        }
    }
    LaunchedEffect(state.me, state.starting, route) {
        if (!state.starting) {
            val destination = if (state.me == null) "login" else "today"
            if (route == "launch" || (state.me == null && route != "login") || (state.me != null && route == "login")) nav.navigate(destination) { popUpTo(nav.graph.id) { inclusive = true }; launchSingleTop = true }
        }
    }
    LaunchedEffect(state.navigationAnimalId) {
        state.navigationAnimalId?.let { id ->
            if (route?.startsWith("event/") == true) nav.popBackStack() else nav.navigate("animal/$id")
            vm.clearNavigationAnimal()
        }
    }
    LaunchedEffect(state.toast, state.undoId) {
        state.toast?.let { message ->
            val shown = when (message) {
                "network" -> noConnectionText
                "session" -> expiredText
                "found" -> foundText
                "saved" -> savedText
                "undone" -> undoneText
                else -> message
            }
            val result = snackbarHostState.showSnackbar(shown, actionLabel = if (state.undoId != null) undoLabel else null, withDismissAction = state.undoId != null)
            if (result == SnackbarResult.ActionPerformed) { vm.undo(); vm.clearToast() } else vm.clearSnackbar()
        }
    }
    val mainRoute = route in setOf("today", "animals", "scan", "profile")
    Scaffold(
        containerColor = BoviColors.background,
        snackbarHost = { SnackbarHost(snackbarHostState) },
        bottomBar = {
            if (state.me != null && mainRoute) NavigationBar(containerColor = BoviColors.surface) {
                val items = listOf(Triple("today", R.string.today, Icons.Default.Home), Triple("animals", R.string.animals, Icons.Default.Pets), Triple("scan", R.string.scanner, Icons.Default.QrCodeScanner), Triple("profile", R.string.profile, Icons.Default.Person))
                items.forEach { (destination, title, icon) -> NavigationBarItem(
                    selected = route == destination,
                    onClick = { if (route != destination) nav.navigate(destination) { popUpTo("today") { saveState = true }; launchSingleTop = true; restoreState = true } },
                    icon = { Icon(icon, contentDescription = stringResource(title)) },
                    label = { Text(stringResource(title)) }
                ) }
            }
        }
    ) { padding ->
        NavHost(navController = nav, startDestination = "launch", modifier = Modifier.padding(padding).consumeWindowInsets(padding).imePadding()) {
            composable("launch") { LaunchScreen(state.starting) }
            composable("login") { LoginScreen(state, vm) }
            composable("today") { TodayScreen(state, vm) { nav.navigate("animal/$it") } }
            composable("animals") { AnimalsScreen(state, vm) { nav.navigate("animal/$it") } }
            composable("scan") { ScanScreen(state, vm) }
            composable("profile") { ProfileScreen(state, vm) }
            composable("animal/{id}") { entry ->
                val id = entry.arguments?.getString("id").orEmpty()
                LaunchedEffect(id) { if (state.animal?.id != id) vm.openAnimal(id) }
                PassportScreen(state, vm, nav)
            }
            composable("event/{animalId}/{type}") { entry ->
                val id = entry.arguments?.getString("animalId").orEmpty()
                val type = entry.arguments?.getString("type").orEmpty()
                LaunchedEffect(entry.id) { vm.beginEvent(type) }
                EventScreen(state, vm, id) { nav.popBackStack() }
            }
        }
    }
}

@Composable private fun LaunchScreen(loading: Boolean) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { if (loading) CircularProgressIndicator(color = BoviColors.primary) }
}

@Composable private fun LoginScreen(state: AppUiState, vm: AppViewModel) {
    var showPassword by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        BrandMark()
        Spacer(Modifier.height(20.dp))
        Text(stringResource(R.string.login_title), style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(24.dp))
        OutlinedTextField(state.login, vm::setLogin, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.login)) }, singleLine = true, shape = RoundedCornerShape(12.dp))
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(state.password, vm::setPassword, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.password)) }, singleLine = true, shape = RoundedCornerShape(12.dp), visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(), trailingIcon = {
            IconButton(onClick = { showPassword = !showPassword }, modifier = Modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp)) { Icon(if (showPassword) Icons.Default.VisibilityOff else Icons.Default.Visibility, stringResource(if (showPassword) R.string.hide_password else R.string.show_password)) }
        })
        if (state.loginError != null) ErrorMessage(state.loginError)
        Spacer(Modifier.height(16.dp))
        Button(onClick = { vm.signIn() }, enabled = !state.starting && state.login.isNotBlank() && state.password.isNotBlank(), modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp), shape = RoundedCornerShape(12.dp)) {
            if (state.starting) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp) else Text(stringResource(R.string.sign_in))
        }
        if (state.demos.isNotEmpty()) {
            Spacer(Modifier.height(24.dp)); Text(stringResource(R.string.demo_accounts), color = BoviColors.muted)
            FlowRowChips(state.demos) { vm.pickDemo(it) }
        }
    }
}

@Composable private fun BrandMark() {
    Box(Modifier.size(76.dp).clip(RoundedCornerShape(24.dp)).background(BoviColors.primary), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Image(painterResource(R.drawable.ic_launcher_foreground), contentDescription = null, modifier = Modifier.size(64.dp))
        }
    }
}

@Composable private fun FlowRowChips(accounts: List<DemoAccount>, onPick: (DemoAccount) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
        accounts.forEach { account -> AssistChip(onClick = { onPick(account) }, label = { Text("${account.full_name} · ${stringResource(roleLabel(account.role))}") }, modifier = Modifier.fillMaxWidth()) }
    }
}

@Composable private fun TodayScreen(state: AppUiState, vm: AppViewModel, open: (String) -> Unit) {
    Column(Modifier.fillMaxSize()) {
        ScreenHeader(stringResource(R.string.today), state.today?.as_of?.let { stringResource(R.string.data_as_of, farmDate(it)) }) {
            IconButton(onClick = { vm.loadToday() }, modifier = Modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp)) { Icon(Icons.Default.Refresh, stringResource(R.string.retry), tint = BoviColors.primary) }
        }
        when {
            state.todayLoading && state.today == null -> LoadingState()
            state.todayError != null -> ErrorPanel(state.todayError, vm::loadToday)
            state.today?.lists.isNullOrEmpty() -> EmptyPanel(stringResource(R.string.no_results))
            else -> LazyColumn(contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                state.today!!.lists.forEach { list ->
                    item(key = list.key) {
                        Surface(shape = RoundedCornerShape(20.dp), color = BoviColors.surface, shadowElevation = 1.dp, modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically) { Text(list.title, Modifier.weight(1f), fontWeight = FontWeight.SemiBold, fontSize = 18.sp); Text(list.total.toString(), color = BoviColors.primary, fontWeight = FontWeight.Bold) }
                                Spacer(Modifier.height(8.dp))
                                if (list.rows.isEmpty()) Text(list.empty, color = BoviColors.muted)
                                list.rows.forEach { row ->
                                    HorizontalDivider(color = BoviColors.border)
                                    Row(Modifier.fillMaxWidth().clickable { open(row.animal_id) }.padding(vertical = 11.dp), verticalAlignment = Alignment.CenterVertically) {
                                        Column(Modifier.weight(1f)) { Text(row.inv?.toString() ?: row.name ?: "—", fontWeight = FontWeight.Medium); row.name?.takeIf { it.isNotBlank() }?.let { Text(it, color = BoviColors.muted, fontSize = 13.sp) } }
                                        Column(horizontalAlignment = Alignment.End) {
                                            list.columns.take(2).forEach { column ->
                                                val cell = row.cells[column.key]
                                                val value = if (cell == null || cell is kotlinx.serialization.json.JsonNull) "—" else cell.toString().trim('"')
                                                Text("${column.title}: $value", fontSize = 13.sp, color = BoviColors.muted)
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable private fun AnimalsScreen(state: AppUiState, vm: AppViewModel, open: (String) -> Unit) {
    val listState = rememberLazyListState()
    LaunchedEffect(Unit) { if (state.animals.isEmpty() && state.hits == null) vm.loadAnimals() }
    LaunchedEffect(state.animals.size, state.animalsLoading, state.hits, state.query, listState) {
        if (state.hits == null && state.query.isBlank() && state.animals.isNotEmpty() && state.animals.size < state.animalTotal && !state.animalsLoading) {
            snapshotFlow { listState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0 }
                .first { lastVisible -> lastVisible >= state.animals.size - 4 }
            vm.loadAnimals(reset = false)
        }
    }
    Column(Modifier.fillMaxSize()) {
        ScreenHeader(stringResource(R.string.animals), null)
        OutlinedTextField(state.query, vm::query, Modifier.fillMaxWidth().padding(horizontal = 16.dp), placeholder = { Text(stringResource(R.string.search_animals)) }, leadingIcon = { Icon(Icons.Default.Search, null) }, singleLine = true, shape = RoundedCornerShape(14.dp))
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(state.milkOnly, { vm.filter(milk = !state.milkOnly) }, label = { Text(stringResource(R.string.milk_withhold)) })
            FilterChip(state.alarmsOnly, { vm.filter(alarm = !state.alarmsOnly) }, label = { Text(stringResource(R.string.alarms)) })
            FilterChip(state.gapsOnly, { vm.filter(gaps = !state.gapsOnly) }, label = { Text(stringResource(R.string.data_gaps)) })
            FilterChip(state.sexFilter == "female", { vm.filter(sex = if (state.sexFilter == "female") null else "female") }, label = { Text(stringResource(R.string.female_only)) })
            FilterChip(state.sexFilter == "male", { vm.filter(sex = if (state.sexFilter == "male") null else "male") }, label = { Text(stringResource(R.string.male_only)) })
        }
        if (state.hits != null) {
            LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(state.hits!!, key = { it.id }) { hit -> AnimalCard(hit.inv, hit.inzh, hit.name, hit.group, null, null, open = { open(hit.id) }) }
                if (state.hits!!.isEmpty()) item { EmptyPanel(stringResource(R.string.no_results)) }
            }
        } else when {
            state.animalsLoading && state.animals.isEmpty() -> LoadingState()
            state.animalsError != null -> ErrorPanel(state.animalsError, { vm.loadAnimals() })
            else -> LazyColumn(state = listState, modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(state.animals, key = { it.id }) { item -> AnimalCard(item.inv, item.inzh, item.name, item.group, item.phys, item.milk_withhold_until, item.dim, item.gaps_count, item.has_alarm, open = { open(item.id) }) }
                if (state.animalsLoading) item { Box(Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() } }
            }
        }
    }
}

@Composable private fun AnimalCard(inv: Int?, inzh: String?, name: String?, group: String?, phys: String?, milkUntil: String?, dim: Int? = null, gaps: Int = 0, alarm: Boolean = false, open: () -> Unit) {
    Surface(onClick = open, shape = RoundedCornerShape(18.dp), color = BoviColors.surface, shadowElevation = 1.dp) {
        Column(Modifier.fillMaxWidth().padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(name?.takeIf { it.isNotBlank() } ?: "—", fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                    Text("${stringResource(R.string.inventory)} ${inv ?: "—"}  ·  ${inzh ?: "—"}", color = BoviColors.muted, fontFamily = BoviFonts.mono, fontSize = 12.sp)
                }
                if (phys != null) StatusPill(stringResource(stateLabel(phys)), phys)
            }
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(group ?: "—", Modifier.weight(1f), color = BoviColors.muted, fontSize = 13.sp)
                if (dim != null) Text("${stringResource(R.string.milking_days)}: $dim", color = BoviColors.muted, fontSize = 12.sp)
                if (gaps > 0) Text("  ·  $gaps", color = BoviColors.warning, fontSize = 12.sp)
            }
            if (milkUntil != null || alarm) {
                Spacer(Modifier.height(7.dp))
                Text(if (milkUntil != null) stringResource(R.string.milk_ok_until, farmDate(milkUntil)) else stringResource(R.string.alarm), color = BoviColors.danger, fontSize = 12.sp, fontWeight = FontWeight.Medium)
            }
        }
    }
}

@Composable private fun StatusPill(label: String, state: String) {
    val color = when (state) { "pregnant" -> BoviColors.ok; "open", "disposed" -> BoviColors.danger; "inseminated", "dry" -> BoviColors.warning; else -> BoviColors.primary }
    Surface(color = color.copy(alpha = .11f), shape = CircleShape) { Text(label, Modifier.padding(horizontal = 10.dp, vertical = 5.dp), color = color, fontSize = 12.sp, fontWeight = FontWeight.Medium) }
}

@Composable private fun ScanScreen(state: AppUiState, vm: AppViewModel) {
    val context = LocalContext.current
    val haptics = LocalHapticFeedback.current
    var manual by remember { mutableStateOf("") }
    var torch by remember { mutableStateOf(false) }
    var requestedCamera by remember { mutableStateOf(false) }
    var cameraAllowed by remember { mutableStateOf(ContextCompat.checkSelfPermission(context, android.Manifest.permission.CAMERA) == PermissionChecker.PERMISSION_GRANTED) }
    val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { cameraAllowed = it; requestedCamera = true }
    Column(Modifier.fillMaxSize().padding(16.dp)) {
        ScreenHeader(stringResource(R.string.scanner), null)
        if (cameraAllowed) {
            key(state.scanMessage) {
                CameraPreview(Modifier.weight(1f).fillMaxWidth(), torch) { code -> haptics.performHapticFeedback(HapticFeedbackType.LongPress); vm.scan(code) }
            }
            Text(stringResource(R.string.scan_hint), Modifier.align(Alignment.CenterHorizontally).padding(12.dp), color = BoviColors.muted)
            OutlinedButton(onClick = { torch = !torch }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Icon(Icons.Default.FlashlightOn, null); Spacer(Modifier.width(8.dp)); Text(stringResource(if (torch) R.string.torch_off else R.string.torch_on)) }
        } else {
            Surface(Modifier.weight(1f).fillMaxWidth(), color = BoviColors.sunken, shape = RoundedCornerShape(20.dp)) {
                Column(Modifier.padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                    Icon(Icons.Default.CameraAlt, null, Modifier.size(44.dp), tint = BoviColors.primary)
                    Text(stringResource(R.string.camera_permission), Modifier.padding(vertical = 14.dp), color = BoviColors.muted)
                    Button(onClick = {
                        if (!requestedCamera) permissionLauncher.launch(android.Manifest.permission.CAMERA)
                        else context.startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)))
                    }) { Text(stringResource(if (requestedCamera) R.string.camera_open_settings else R.string.enable_camera)) }
                }
            }
        }
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(manual, { manual = it }, Modifier.fillMaxWidth(), placeholder = { Text(stringResource(R.string.manual_code)) }, singleLine = true, shape = RoundedCornerShape(12.dp), trailingIcon = {
            IconButton(onClick = { vm.scan(manual) }, enabled = manual.isNotBlank() && !state.scanBusy, modifier = Modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp)) { Icon(Icons.Default.Search, null) }
        })
        state.scanMessage?.let {
            Text(if (it == "network") stringResource(R.string.no_connection) else stringResource(R.string.not_found, it), color = BoviColors.danger, modifier = Modifier.padding(8.dp))
            TextButton(onClick = vm::resetScan, modifier = Modifier.heightIn(min = 48.dp)) { Text(stringResource(R.string.scan_again)) }
        }
        if (state.scanBusy) LinearProgressIndicator(Modifier.fillMaxWidth())
    }
}

@Composable private fun CameraPreview(modifier: Modifier, torch: Boolean, onCode: (String) -> Unit) {
    val context = LocalContext.current
    val lifecycleOwner = androidx.lifecycle.compose.LocalLifecycleOwner.current
    var camera by remember { mutableStateOf<androidx.camera.core.Camera?>(null) }
    val analyzer = remember(onCode) { BarcodeAnalyzer(onCode) }
    DisposableEffect(analyzer) { onDispose { analyzer.close() } }
    LaunchedEffect(camera, torch) { camera?.cameraControl?.enableTorch(torch) }
    Box(modifier.clip(RoundedCornerShape(22.dp))) {
    AndroidView(modifier = Modifier.fillMaxSize(), factory = { ctx ->
        val previewView = androidx.camera.view.PreviewView(ctx)
        val providerFuture = androidx.camera.lifecycle.ProcessCameraProvider.getInstance(ctx)
        providerFuture.addListener({
            val provider = providerFuture.get()
            val preview = androidx.camera.core.Preview.Builder().build().also { it.setSurfaceProvider(previewView.surfaceProvider) }
            val analysis = androidx.camera.core.ImageAnalysis.Builder().setBackpressureStrategy(androidx.camera.core.ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build().also { it.setAnalyzer(ContextCompat.getMainExecutor(ctx), analyzer) }
            runCatching {
                provider.unbindAll()
                camera = provider.bindToLifecycle(lifecycleOwner, androidx.camera.core.CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
            }
        }, ContextCompat.getMainExecutor(ctx))
        previewView
    })
    Box(Modifier.align(Alignment.Center).size(230.dp).border(2.dp, Color.White.copy(alpha = .9f), RoundedCornerShape(22.dp)))
    }
}

@Composable private fun PassportScreen(state: AppUiState, vm: AppViewModel, nav: NavHostController) {
    val animal = state.animal
    var showEvents by remember { mutableStateOf(false) }
    var showCertificate by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(start = 8.dp, end = 16.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { nav.popBackStack() }, modifier = Modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp)) { Icon(Icons.AutoMirrored.Filled.ArrowBack, stringResource(R.string.passport)) }
            Text(stringResource(R.string.passport), style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f), fontWeight = FontWeight.SemiBold)
            IconButton(onClick = { animal?.let { vm.loadCertificate(it.id); showCertificate = true } }, modifier = Modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp)) { Icon(Icons.Default.QrCode2, stringResource(R.string.certificate), tint = BoviColors.primary) }
        }
        when {
            state.passportLoading -> LoadingState()
            state.passportError != null -> ErrorPanel(state.passportError, { animal?.id?.let(vm::openAnimal) })
            animal != null -> {
                LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    item {
                        Surface(color = BoviColors.surface, shape = RoundedCornerShape(20.dp), shadowElevation = 1.dp) {
                            Column(Modifier.padding(18.dp)) {
                                Text(animal.inv?.toString() ?: "—", color = BoviColors.primary, fontFamily = BoviFonts.mono, fontSize = 13.sp)
                                Text(animal.name ?: stringResource(R.string.unknown_value), fontSize = 25.sp, fontWeight = FontWeight.SemiBold)
                                Text("${animal.inzh ?: "—"} · ${animal.breed ?: "—"}", color = BoviColors.muted, fontFamily = BoviFonts.mono, fontSize = 13.sp)
                                Spacer(Modifier.height(12.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) { InfoCell(stringResource(R.string.birth_date), farmDate(animal.birth_date), Modifier.weight(1f)); InfoCell(stringResource(R.string.group), animal.state.group ?: "—", Modifier.weight(1f)) }
                                Spacer(Modifier.height(8.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) { InfoCell(stringResource(R.string.status), stringResource(stateLabel(animal.state.phys)), Modifier.weight(1f)); InfoCell(stringResource(R.string.milking_days), animal.state.dim?.toString() ?: "—", Modifier.weight(1f)) }
                                (animal.state.milk_withhold?.let { listOf(it.until) } ?: emptyList()).firstOrNull()?.let { until -> Text(stringResource(R.string.milk_ok_until, farmDate(until)), Modifier.fillMaxWidth().padding(top = 12.dp).background(Color(0xFFFBE6E3), RoundedCornerShape(10.dp)).padding(12.dp), color = BoviColors.danger, fontWeight = FontWeight.SemiBold) }
                                animal.alarms.forEach { Text(it.text, Modifier.padding(top = 8.dp), color = BoviColors.danger) }
                                animal.gaps.forEach { Text(it.text, Modifier.padding(top = 4.dp), color = BoviColors.warning, fontSize = 12.sp) }
                                animal.source?.let { Text(stringResource(R.string.source_ref, it.sheet, it.row), Modifier.padding(top = 10.dp), color = BoviColors.muted, fontSize = 12.sp) }
                            }
                        }
                    }
                    item {
                        val tabs = listOf("timeline" to R.string.timeline, "reproduction" to R.string.reproduction, "health" to R.string.health, "lactations" to R.string.lactations, "movements" to R.string.movements, "offspring" to R.string.offspring)
                        ScrollableTabRow(selectedTabIndex = tabs.indexOfFirst { it.first == state.tab }.coerceAtLeast(0), containerColor = BoviColors.background, edgePadding = 0.dp) {
                            tabs.forEach { (key, title) -> Tab(selected = state.tab == key, onClick = { vm.openTab(key) }, text = { Text(stringResource(title), maxLines = 1) }) }
                        }
                    }
                    when {
                        state.tab in listOf("reproduction", "health") && !hasTabPermission(state.me, state.tab) -> item { EmptyPanel(stringResource(R.string.no_access, stringResource(if (state.tab == "health") R.string.role_vet else R.string.role_zootech))) }
                        state.tabLoading -> item { Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() } }
                        state.tabError != null -> item { ErrorPanel(state.tabError, { vm.openTab(state.tab) }) }
                        state.tabRows.isEmpty() -> item { EmptyPanel(stringResource(R.string.empty_section)) }
                        else -> items(state.tabRows) { row ->
                            Surface(color = BoviColors.surface, shape = RoundedCornerShape(16.dp)) { Column(Modifier.fillMaxWidth().padding(14.dp)) { Text(row.title, fontWeight = FontWeight.SemiBold); if (row.summary.isNotBlank()) Text(row.summary, color = BoviColors.muted, modifier = Modifier.padding(top = 4.dp)); row.source?.let { Text(stringResource(R.string.source_ref, it.sheet, it.row), color = BoviColors.muted, fontSize = 12.sp, modifier = Modifier.padding(top = 5.dp)) } } }
                        }
                    }
                }
                if (eventTypes.any { (type, _) -> canEvent(state.me, type) }) {
                    Button(onClick = { showEvents = true }, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).heightIn(min = 52.dp), shape = RoundedCornerShape(14.dp)) { Text(stringResource(R.string.event_add)) }
                } else {
                    val roles = listOf(R.string.role_zootech, R.string.role_vet, R.string.role_operator).map { stringResource(it) }.joinToString(", ")
                    Text(stringResource(R.string.no_access, roles), Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp), color = BoviColors.muted, fontSize = 13.sp)
                }
            }
        }
    }
    if (showEvents) {
        ModalBottomSheet(onDismissRequest = { showEvents = false }) {
            Text(stringResource(R.string.event_add), Modifier.padding(horizontal = 20.dp), style = MaterialTheme.typography.titleLarge)
            val available = eventTypes.filter { (type, _) -> canEvent(state.me, type) }
            available.forEach { (type, label) -> ListItem(headlineContent = { Text(stringResource(label)) }, modifier = Modifier.clickable { showEvents = false; nav.navigate("event/${animal?.id}/$type") }) }
            Spacer(Modifier.height(24.dp))
        }
    }
    if (showCertificate && animal != null) CertificateSheet(state, vm, animal, { showCertificate = false })
}

@Composable private fun InfoCell(label: String, value: String, modifier: Modifier = Modifier) {
    Column(modifier) { Text(label, color = BoviColors.muted, fontSize = 12.sp); Text(value, fontWeight = FontWeight.Medium, maxLines = 2) }
}

private fun hasTabPermission(me: Me?, tab: String): Boolean = when (tab) {
    "reproduction" -> me?.permissions?.contains("repro:read") == true
    "health" -> me?.permissions?.contains("vet:read") == true
    else -> true
}

private fun eventIsValid(draft: EventDraft): Boolean {
    if (!draft.date.matches(Regex("\\d{4}-\\d{2}-\\d{2}"))) return false
    return when (draft.type) {
        "treatment" -> draft.diagnosis.isNotBlank() && draft.drug.isNotBlank() && draft.course.toIntOrNull()?.let { it in 0..60 } == true && draft.withdrawal.toIntOrNull()?.let { it in 0..60 } == true
        "insemination" -> draft.bullId.isNotBlank() && draft.technician.isNotBlank() && draft.heat in setOf("observation", "synchronization")
        "calving" -> draft.ease in setOf("easy", "assisted", "difficult") && (!draft.calfAlive || draft.calfSex in setOf("female", "male"))
        "movement" -> draft.group.isNotBlank()
        "disposal" -> draft.kind in disposalKinds.map { it.first } && draft.reason.isNotBlank() && draft.actNo.isNotBlank() && (draft.weight.isBlank() || draft.weight.replace(',', '.').toDoubleOrNull()?.let { it > 0 } == true)
        else -> draft.result in setOf("pregnant", "open")
    }
}

private val disposalKinds = listOf("sale" to R.string.kind_sale, "breeding_sale" to R.string.kind_breeding_sale, "cull_sale" to R.string.kind_cull_sale, "forced_cull" to R.string.kind_forced_cull, "death" to R.string.kind_death, "other" to R.string.kind_other)

private val eventTypes = listOf("treatment" to R.string.treatment, "insemination" to R.string.insemination, "pregnancy-check" to R.string.pregnancy_check, "calving" to R.string.calving, "movement" to R.string.movement_event, "disposal" to R.string.disposal)

private fun canEvent(me: Me?, type: String): Boolean = when (type) {
    "treatment" -> me?.permissions?.contains("vet:write") == true
    "insemination", "pregnancy-check" -> me?.permissions?.contains("repro:write") == true
    "calving" -> me?.permissions?.contains("calvings:write") == true
    "disposal" -> me?.permissions?.contains("disposal:write") == true
    else -> me?.permissions?.contains("movements:write") == true
}

@Composable private fun CertificateSheet(state: AppUiState, vm: AppViewModel, animal: AnimalDetail, dismiss: () -> Unit) {
    val context = LocalContext.current
    val token = state.certificate?.public_token
    val url = token?.let { "${BuildConfig.WEB_BASE_URL}/verify/$it" }
    ModalBottomSheet(onDismissRequest = dismiss) {
        Text(stringResource(R.string.certificate), Modifier.padding(horizontal = 20.dp), style = MaterialTheme.typography.titleLarge)
    if (state.certificateLoading) {
        CircularProgressIndicator(Modifier.padding(24.dp).align(Alignment.CenterHorizontally))
    } else if (token == null) {
            Text(stringResource(R.string.empty_section), Modifier.padding(20.dp), color = BoviColors.muted)
            Button(onClick = { vm.issueCertificate(animal.id) }, Modifier.fillMaxWidth().padding(horizontal = 20.dp)) { Text(stringResource(R.string.issue_qr)) }
        } else {
            url?.let { QRImage(it, Modifier.size(230.dp).align(Alignment.CenterHorizontally).padding(16.dp)) }
            Text(url.orEmpty(), Modifier.padding(horizontal = 20.dp), color = BoviColors.muted, fontSize = 12.sp)
            Row(Modifier.fillMaxWidth().padding(16.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(onClick = { val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, url); context.startActivity(Intent.createChooser(send, null)) }, modifier = Modifier.weight(1f).heightIn(min = 48.dp)) { Text(stringResource(R.string.share)) }
                OutlinedButton(onClick = { vm.revokeCertificate(animal.id) }, modifier = Modifier.weight(1f).heightIn(min = 48.dp)) { Text(stringResource(R.string.revoke)) }
            }
        }
        Spacer(Modifier.height(20.dp))
    }
}

@Composable private fun QRImage(content: String, modifier: Modifier = Modifier) {
    val image: ImageBitmap? = remember(content) {
        runCatching {
            val matrix = QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, 640, 640)
            val bitmap = android.graphics.Bitmap.createBitmap(matrix.width, matrix.height, android.graphics.Bitmap.Config.ARGB_8888)
            for (x in 0 until matrix.width) for (y in 0 until matrix.height) bitmap.setPixel(x, y, if (matrix[x, y]) android.graphics.Color.BLACK else android.graphics.Color.WHITE)
            bitmap.asImageBitmap()
        }.getOrNull()
    }
    image?.let { Image(it, contentDescription = content, modifier = modifier.background(Color.White)) }
}

@Composable private fun EventScreen(state: AppUiState, vm: AppViewModel, animalId: String, back: () -> Unit) {
    val draft = state.draft
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = back, modifier = Modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp)) { Icon(Icons.AutoMirrored.Filled.ArrowBack, stringResource(R.string.cancel)) }
            Text(stringResource(when (draft.type) { "treatment" -> R.string.treatment; "insemination" -> R.string.insemination; "pregnancy-check" -> R.string.pregnancy_check; "calving" -> R.string.calving; "disposal" -> R.string.disposal; else -> R.string.movement_event }), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
        }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (draft.type in kz.boviid.app.voice.VoiceDraftParser.SUPPORTED) {
                VoiceDraftPanel(draft.type, state.animal, state.dictionaries, state.me?.as_of_date.orEmpty(), vm::applyVoice)
            }
            EventDateField(draft.date, state.me?.as_of_date.orEmpty()) { value -> vm.editDraft { it.copy(date = value) } }
            when (draft.type) {
                "treatment" -> {
                    OutlinedTextField(draft.diagnosis, { value -> vm.editDraft { it.copy(diagnosis = value) } }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.diagnosis)) })
                    OutlinedTextField(draft.drug, { value -> vm.editDraft { it.copy(drug = value) } }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.drug)) })
                    state.dictionaries?.drugs?.forEach { drug -> AssistChip(onClick = { vm.editDraft { it.copy(drug = drug.name, course = drug.course_days.toString(), withdrawal = drug.milk_withdrawal_days.toString()) } }, label = { Text(drug.name) }) }
                    OutlinedTextField(draft.dose, { value -> vm.editDraft { it.copy(dose = value) } }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.dose)) }, singleLine = true)
                    OutlinedTextField(draft.course, { value -> vm.editDraft { it.copy(course = value) } }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.course_days)) }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
                    OutlinedTextField(draft.withdrawal, { value -> vm.editDraft { it.copy(withdrawal = value) } }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.withdrawal_days)) }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
                    val milkAvailableDate = runCatching {
                        java.time.LocalDate.parse(draft.date).plusDays((draft.course.toLongOrNull() ?: 0L) + (draft.withdrawal.toLongOrNull() ?: 0L)).toString()
                    }.getOrNull()
                    if (milkAvailableDate != null && (draft.withdrawal.toIntOrNull() ?: 0) > 0) {
                        Text(stringResource(R.string.milk_ok_until, farmDate(milkAvailableDate)), color = BoviColors.danger, fontWeight = FontWeight.Medium)
                    }
                }
                "insemination" -> {
                    val bulls = state.dictionaries?.bulls.orEmpty()
                    val selectedBull = bulls.firstOrNull { it.id == draft.bullId }?.let { "${it.name} · ${it.code}" }.orEmpty()
                    OutlinedTextField(selectedBull, {}, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.bull)) }, readOnly = true, singleLine = true)
                    bulls.forEach { bull -> FilterChip(draft.bullId == bull.id, { vm.editDraft { it.copy(bullId = bull.id) } }, label = { Text("${bull.name} · ${bull.code}") }) }
                    OutlinedTextField(draft.technician, { value -> vm.editDraft { it.copy(technician = value) } }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.technician)) })
                    state.dictionaries?.technicians?.forEach { name -> AssistChip(onClick = { vm.editDraft { it.copy(technician = name) } }, label = { Text(name) }) }
                    Text(stringResource(R.string.heat_detection), color = BoviColors.muted)
                    ChoiceChips(listOf("observation" to R.string.observation, "synchronization" to R.string.synchronization), draft.heat) { selected -> vm.editDraft { draftState -> draftState.copy(heat = selected) } }
                }
                "pregnancy-check" -> ChoiceChips(listOf("pregnant" to R.string.pregnant, "open" to R.string.open), draft.result) { selected -> vm.editDraft { draftState -> draftState.copy(result = selected) } }
                "calving" -> {
                    ChoiceChips(listOf("easy" to R.string.easy, "assisted" to R.string.assisted, "difficult" to R.string.difficult), draft.ease) { selected -> vm.editDraft { draftState -> draftState.copy(ease = selected) } }
                    Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(draft.calfAlive, { value -> vm.editDraft { it.copy(calfAlive = value) } }); Text(stringResource(R.string.calf_alive)) }
                    ChoiceChips(listOf("female" to R.string.female, "male" to R.string.male), draft.calfSex) { selected -> vm.editDraft { draftState -> draftState.copy(calfSex = selected) } }
                }
                "disposal" -> {
                    Text(stringResource(R.string.disposal_kind), color = BoviColors.muted)
                    disposalKinds.forEach { (value, title) -> FilterChip(draft.kind == value, { vm.editDraft { it.copy(kind = value) } }, label = { Text(stringResource(title)) }) }
                    OutlinedTextField(draft.reason, { value -> vm.editDraft { it.copy(reason = value) } }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.disposal_reason)) })
                    state.dictionaries?.disposal_reasons?.forEach { reason -> AssistChip(onClick = { vm.editDraft { it.copy(reason = reason) } }, label = { Text(reason) }) }
                    OutlinedTextField(draft.weight, { value -> vm.editDraft { it.copy(weight = value) } }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.live_weight)) }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                    OutlinedTextField(draft.actNo, { value -> vm.editDraft { it.copy(actNo = value) } }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.act_no)) }, singleLine = true, textStyle = LocalTextStyle.current.copy(fontFamily = BoviFonts.mono))
                    Text(stringResource(R.string.disposal_warning), color = BoviColors.danger, fontWeight = FontWeight.Medium)
                }
                else -> {
                    OutlinedTextField(draft.group, { value -> vm.editDraft { it.copy(group = value) } }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.group)) })
                    state.dictionaries?.groups?.forEach { group -> AssistChip(onClick = { vm.editDraft { it.copy(group = group.name) } }, label = { Text(group.name) }) }
                    OutlinedTextField(draft.reason, { value -> vm.editDraft { it.copy(reason = value) } }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.move_reason)) }, singleLine = true)
                }
            }
            state.eventError?.let { ErrorMessage(it) }
            Spacer(Modifier.height(8.dp))
        }
        Button(onClick = { vm.saveEvent(animalId) }, enabled = !state.eventBusy && eventIsValid(draft), modifier = Modifier.fillMaxWidth().padding(16.dp).heightIn(min = 52.dp), shape = RoundedCornerShape(14.dp)) {
            if (state.eventBusy) CircularProgressIndicator(Modifier.size(20.dp), color = Color.White, strokeWidth = 2.dp) else Text(stringResource(R.string.save))
        }
    }
}

@Composable private fun EventDateField(value: String, maxDate: String, onChange: (String) -> Unit) {
    val context = LocalContext.current
    val max = runCatching { SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).parse(maxDate)?.time }.getOrNull()
    val openPicker = {
        val initial = runCatching { SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).parse(value) }.getOrNull()
        val now = initial ?: java.util.Date()
        android.app.DatePickerDialog(context, { _, year, month, day -> onChange(String.format(Locale.ROOT, "%04d-%02d-%02d", year, month + 1, day)) }, now.year + 1900, now.month, now.date).apply { if (max != null) datePicker.maxDate = max }.show()
    }
    OutlinedTextField(value = value, onValueChange = {}, modifier = Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.event_date)) }, readOnly = true, singleLine = true, trailingIcon = { IconButton(onClick = openPicker) { Icon(Icons.Default.CalendarMonth, null) } })
}

@Composable private fun ChoiceChips(options: List<Pair<String, Int>>, selected: String, onSelect: (String) -> Unit) {
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        options.forEach { (value, title) -> FilterChip(selected == value, { onSelect(value) }, label = { Text(stringResource(title)) }) }
    }
}

@Composable private fun ProfileScreen(state: AppUiState, vm: AppViewModel) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(18.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        ScreenHeader(stringResource(R.string.profile), null)
        state.me?.let { me ->
            Surface(color = BoviColors.surface, shape = RoundedCornerShape(20.dp)) {
                Column(Modifier.fillMaxWidth().padding(18.dp)) {
                    Text(me.user.full_name, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
                    Text(stringResource(roleLabel(me.user.role)), color = BoviColors.muted)
                    Text(stringResource(R.string.data_as_of, farmDate(me.as_of_date)), color = BoviColors.muted, fontSize = 13.sp, modifier = Modifier.padding(top = 6.dp))
                }
            }
        }
        Text(stringResource(R.string.language), style = MaterialTheme.typography.titleMedium)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedButton(onClick = { AppCompatDelegate.setApplicationLocales(LocaleListCompat.forLanguageTags("ru")) }, modifier = Modifier.weight(1f).heightIn(min = 48.dp)) { Text(stringResource(R.string.russian)) }
            OutlinedButton(onClick = { AppCompatDelegate.setApplicationLocales(LocaleListCompat.forLanguageTags("kk")) }, modifier = Modifier.weight(1f).heightIn(min = 48.dp)) { Text(stringResource(R.string.kazakh)) }
        }
        Text(stringResource(R.string.dark_theme), color = BoviColors.muted, fontSize = 13.sp)
        if (BuildConfig.DEBUG) {
            OutlinedTextField(state.apiAddress, vm::apiAddress, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.api_address)) }, singleLine = true)
            OutlinedButton(onClick = vm::saveApiAddress, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text(stringResource(R.string.save)) }
        }
        OutlinedButton(onClick = { vm.signOut() }, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp), colors = ButtonDefaults.outlinedButtonColors(contentColor = BoviColors.danger)) { Text(stringResource(R.string.sign_out)) }
    }
}

@Composable private fun ScreenHeader(title: String, subtitle: String?, action: @Composable () -> Unit = {}) {
    Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 12.dp, top = 14.dp, bottom = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.SemiBold, color = BoviColors.ink)
            subtitle?.let { Text(it, color = BoviColors.muted, fontSize = 13.sp, modifier = Modifier.padding(top = 2.dp)) }
        }
        action()
    }
}

@Composable private fun LoadingState() { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = BoviColors.primary) } }
@Composable private fun EmptyPanel(message: String) { Surface(color = BoviColors.surface, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp)) { Text(message, Modifier.padding(18.dp), color = BoviColors.muted) } }
@Composable private fun ErrorMessage(message: String) { Text(if (message == "network") stringResource(R.string.no_connection) else message, color = BoviColors.danger, modifier = Modifier.padding(top = 8.dp)) }
@Composable private fun ErrorPanel(message: String, retry: () -> Unit) { Column(Modifier.fillMaxWidth().padding(20.dp), horizontalAlignment = Alignment.CenterHorizontally) { ErrorMessage(message); TextButton(onClick = retry, modifier = Modifier.heightIn(min = 48.dp)) { Text(stringResource(R.string.retry)) } } }
