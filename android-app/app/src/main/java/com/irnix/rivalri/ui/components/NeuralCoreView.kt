package com.irnix.rivalri.ui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.irnix.rivalri.ui.theme.IrnixPalette
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

enum class NeuralCoreState(val label: String) {
    IDLE("STANDBY"),
    LISTENING("LISTENING"),
    THINKING("ANALYZING"),
    SPEAKING("SPEAKING"),
    EXECUTING("EXECUTING"),
    SUCCESS("COMPLETED"),
    ERROR("FAULT / BLOCKED"),
}

@Composable
fun NeuralCoreView(
    state: NeuralCoreState,
    size: Dp = 200.dp,
    onTap: () -> Unit = {},
) {
    val transition = rememberInfiniteTransition(label = "irnix_neural_core")
    val phase by transition.animateFloat(
        initialValue = 0f,
        targetValue = (2f * PI).toFloat(),
        animationSpec = infiniteRepeatable(
            animation = tween(
                durationMillis = when (state) {
                    NeuralCoreState.THINKING, NeuralCoreState.EXECUTING -> 2200
                    NeuralCoreState.LISTENING, NeuralCoreState.SPEAKING -> 3000
                    else -> 6400
                },
                easing = LinearEasing,
            ),
            repeatMode = RepeatMode.Restart,
        ),
        label = "phase",
    )

    val primaryColor = when (state) {
        NeuralCoreState.ERROR -> IrnixPalette.RubyCrimson
        NeuralCoreState.SUCCESS -> IrnixPalette.SemanticSuccess
        else -> IrnixPalette.ChampagneGold
    }
    val secondaryColor = when (state) {
        NeuralCoreState.EXECUTING, NeuralCoreState.THINKING -> IrnixPalette.GoldHighlight
        NeuralCoreState.ERROR -> IrnixPalette.RubyCrimson.copy(alpha = 0.55f)
        else -> IrnixPalette.GoldHighlight.copy(alpha = 0.45f)
    }

    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .size(size)
                .clickable(onClick = onTap),
        ) {
            Canvas(modifier = Modifier.size(size)) {
                val center = Offset(this.size.width / 2f, this.size.height / 2f)
                val maxR = this.size.minDimension * 0.44f
                val pulse = 1f + sin(phase * 2f) * when (state) {
                    NeuralCoreState.LISTENING, NeuralCoreState.SPEAKING -> 0.08f
                    NeuralCoreState.EXECUTING -> 0.06f
                    else -> 0.03f
                }

                // Ambient glow
                drawCircle(
                    brush = Brush.radialGradient(
                        colors = listOf(primaryColor.copy(alpha = 0.25f), Color.Transparent),
                        center = center,
                        radius = maxR * 1.15f,
                    ),
                    radius = maxR * 1.15f,
                    center = center,
                )

                // Concentric geometric orbits
                val radii = listOf(0.45f, 0.72f, 0.96f)
                radii.forEachIndexed { idx, factor ->
                    drawCircle(
                        color = (if (idx == 1) secondaryColor else primaryColor).copy(alpha = 0.35f),
                        radius = maxR * factor * pulse,
                        center = center,
                        style = Stroke(width = if (idx == 2) 1.5f else 2.2f),
                    )
                }

                // Synaptic orbital nodes
                val nodePoints = mutableListOf<Offset>()
                for (i in 0 until 12) {
                    val ringRadius = maxR * (0.48f + (i % 3) * 0.23f) * pulse
                    val dir = if (i % 2 == 0) 1f else -1f
                    val angle = phase * dir + (i * (2f * PI.toFloat() / 12f))
                    val pt = Offset(
                        x = center.x + cos(angle) * ringRadius,
                        y = center.y + sin(angle) * ringRadius,
                    )
                    nodePoints.add(pt)
                }

                // Connecting lines
                for (i in nodePoints.indices) {
                    val a = nodePoints[i]
                    val b = nodePoints[(i + 5) % nodePoints.size]
                    drawLine(
                        color = primaryColor.copy(alpha = 0.22f),
                        start = a,
                        end = b,
                        strokeWidth = 1.2f,
                    )
                    drawCircle(
                        color = if (i % 4 == 0) secondaryColor else primaryColor,
                        radius = if (i % 4 == 0) 4.5f else 3.2f,
                        center = a,
                    )
                }

                // Inner nucleus
                drawCircle(
                    color = IrnixPalette.Obsidian,
                    radius = maxR * 0.22f,
                    center = center,
                )
                drawCircle(
                    color = primaryColor,
                    radius = maxR * 0.22f,
                    center = center,
                    style = Stroke(width = 2.6f),
                )
            }
        }
        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = state.label,
            color = primaryColor,
            fontSize = 11.sp,
            fontFamily = FontFamily.Monospace,
            fontWeight = FontWeight.SemiBold,
        )
    }
}
