package app.absentmotion.ui.home

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.absentmotion.ui.theme.Am

@Composable
fun DialogPill(text: String, primary: Boolean = true, enabled: Boolean = true, onClick: () -> Unit) {
    val fill = if (primary) Am.Accent else Am.Button
    val ink = if (primary) Am.OnAccent else Am.OnDark
    Box(
        Modifier
            .fillMaxWidth()
            .background(fill.copy(alpha = if (enabled) 1f else 0.4f), RoundedCornerShape(14.dp))
            .clickable(enabled = enabled, onClick = onClick)
            .padding(vertical = 13.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, color = ink.copy(alpha = if (enabled) 1f else 0.6f), fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
    }
}
