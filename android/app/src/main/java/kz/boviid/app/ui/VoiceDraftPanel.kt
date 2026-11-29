package kz.boviid.app.ui

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.speech.RecognizerIntent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.selection.toggleable
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kz.boviid.app.R
import kz.boviid.app.data.model.AnimalDetail
import kz.boviid.app.data.model.Dictionaries
import kz.boviid.app.ui.theme.BoviColors
import kz.boviid.app.voice.DraftContext
import kz.boviid.app.voice.DraftField
import kz.boviid.app.voice.VoiceDraft
import kz.boviid.app.voice.VoiceDraftParser
import java.time.LocalDate
import java.time.ZoneId

/**
 * Speech → editable text → explicit fields → employee check → transfer into the form.
 * Nothing is saved here; the regular «Сохранить» button and server checks still apply.
 * Recognition runs in the system speech service; the app keeps the text only while the panel is open.
 */
@Composable
fun VoiceDraftPanel(eventType: String, animal: AnimalDetail?, dictionaries: Dictionaries?, maxDate: String, onApply: (VoiceDraft) -> Unit) {
    var open by rememberSaveable(eventType) { mutableStateOf(false) }
    var language by rememberSaveable { mutableStateOf("ru-RU") }
    var transcript by rememberSaveable(eventType) { mutableStateOf("") }
    var draft by remember(eventType) { mutableStateOf<VoiceDraft?>(null) }
    var checked by remember(eventType) { mutableStateOf(false) }
    var notice by remember(eventType) { mutableStateOf<String?>(null) }
    val unavailable = stringResource(R.string.voice_unavailable)
    val nothing = stringResource(R.string.voice_nothing)
    val applied = stringResource(R.string.voice_applied)

    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val text = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.trim()
        if (result.resultCode == Activity.RESULT_OK && !text.isNullOrEmpty()) {
            transcript = text.take(VoiceDraftParser.MAX_LENGTH)
            draft = null; checked = false; notice = null
        } else if (result.resultCode == Activity.RESULT_OK) notice = nothing
    }

    Surface(color = BoviColors.surface, shape = RoundedCornerShape(16.dp)) {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.Mic, null, tint = BoviColors.primary)
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.voice_title), fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                TextButton(onClick = { open = !open }, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text(stringResource(if (open) R.string.voice_hide else R.string.voice_show))
                }
            }
            if (!open) return@Column
            Text(stringResource(R.string.voice_hint), color = BoviColors.muted, fontSize = 13.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(language == "ru-RU", { language = "ru-RU" }, label = { Text(stringResource(R.string.russian)) })
                FilterChip(language == "kk-KZ", { language = "kk-KZ" }, label = { Text(stringResource(R.string.kazakh)) })
            }
            Button(
                onClick = {
                    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
                        .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                    try { launcher.launch(intent) } catch (_: ActivityNotFoundException) { notice = unavailable }
                },
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                shape = RoundedCornerShape(12.dp),
            ) { Icon(Icons.Default.Mic, null); Spacer(Modifier.width(8.dp)); Text(stringResource(R.string.voice_start)) }
            OutlinedTextField(
                transcript,
                { value -> transcript = value.take(VoiceDraftParser.MAX_LENGTH); draft = null; checked = false; notice = null },
                Modifier.fillMaxWidth(),
                label = { Text(stringResource(R.string.voice_text)) },
                minLines = 2,
            )
            OutlinedButton(
                onClick = {
                    notice = null; checked = false
                    draft = runCatching {
                        VoiceDraftParser.parse(
                            transcript,
                            DraftContext(
                                eventType = eventType,
                                animalInv = animal?.inv,
                                animalInzh = animal?.inzh,
                                referenceDate = farmToday(),
                                maxDate = maxDate,
                                drugs = dictionaries?.drugs?.map { it.name }.orEmpty(),
                                diagnoses = dictionaries?.diagnoses?.map { it.name }.orEmpty(),
                                groups = dictionaries?.groups?.map { it.name }.orEmpty(),
                            ),
                        )
                    }.onFailure { notice = it.message }.getOrNull()
                },
                enabled = transcript.isNotBlank(),
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) { Text(stringResource(R.string.voice_parse)) }

            draft?.let { current ->
                if (current.matches.isNotEmpty()) Text(stringResource(R.string.voice_recognized), fontWeight = FontWeight.SemiBold)
                current.matches.forEach { match ->
                    Column {
                        Text("${match.field.label}: ${displayValue(match.field, match.value)}", fontWeight = FontWeight.Medium)
                        Text("«${match.quote}»", color = BoviColors.muted, fontSize = 12.sp)
                    }
                }
                current.issues.forEach { issue ->
                    Text(issue.message, color = if (issue.blocking) BoviColors.danger else BoviColors.warning, fontSize = 13.sp)
                }
                if (current.canApply) {
                    Row(Modifier.fillMaxWidth().toggleable(value = checked, role = Role.Checkbox, onValueChange = { checked = it }), verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked, null)
                        Text(stringResource(R.string.voice_checked))
                    }
                    Button(
                        onClick = { onApply(current); draft = null; checked = false; notice = applied },
                        enabled = checked,
                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        shape = RoundedCornerShape(12.dp),
                    ) { Text(stringResource(R.string.voice_apply)) }
                }
            }
            notice?.let { Text(it, color = BoviColors.muted, fontSize = 13.sp) }
        }
    }
}

private fun displayValue(field: DraftField, value: Any): String = when {
    field == DraftField.RESULT && value == "pregnant" -> "стельная"
    field == DraftField.RESULT && value == "open" -> "яловая"
    else -> value.toString()
}

private fun farmToday(): String =
    LocalDate.now(runCatching { ZoneId.of("Asia/Qyzylorda") }.getOrDefault(ZoneId.of("Asia/Almaty"))).toString()
