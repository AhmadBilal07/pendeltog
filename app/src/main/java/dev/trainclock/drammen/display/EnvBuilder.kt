package dev.trainclock.drammen.display

import dev.trainclock.drammen.domain.Plan
import dev.trainclock.drammen.domain.PlanKind
import dev.trainclock.drammen.domain.TrainLength
import dev.trainclock.drammen.settings.AppSettings
import dev.trainclock.drammen.settings.MotionMode
import dev.trainclock.drammen.settings.SettingsLimits
import java.time.Duration
import java.time.Instant

/** Scene settings: dimming, motion, frame rate, which vehicle to draw, and the burn-in shift. */
internal object EnvBuilder {
    fun build(s: AppSettings, minuteOfDay: Double, now: Instant, plan: Plan?, systemReducedMotion: Boolean): EnvView {
        val primary = plan?.primary
        val shift = if (s.burnInShift) BurnIn.offset(now) else 0.0 to 0.0
        return EnvView(
            dim = s.isDimmed(minuteOfDay),
            motion = if (s.motion == MotionMode.REDUCED || systemReducedMotion) Motion.REDUCED else Motion.FULL,
            fps = s.maxFps.coerceIn(SettingsLimits.FPS),
            density = s.particleDensity.coerceIn(SettingsLimits.DENSITY).toDouble(),
            trainLength = when (primary?.length) {
                TrainLength.SHORT -> TrainLengthView.SHORT
                TrainLength.NORMAL -> TrainLengthView.NORMAL
                null -> TrainLengthView.UNKNOWN
            },
            vehicle = if (primary?.replacementBus == true) Vehicle.BUS else Vehicle.TRAIN,
            scene = scene(plan, now),
            delayFlag = primary?.takeIf { plan.kind != PlanKind.NONE && !it.replacementBus }?.delayMinutes ?: 0,
            shiftX = shift.first,
            shiftY = shift.second,
        )
    }

    /**
     * The train runs while a departure is due within [SCENE_LEAD]; with none (after the last train of the day) it
     * rests until [SCENE_LEAD] before the first one. If the very next departure is cancelled, it stands parked.
     */
    private fun scene(plan: Plan?, now: Instant): TrainScene {
        if (plan == null) return TrainScene.RUNNING // no data yet: keep the scene alive
        val next = (listOfNotNull(plan.primary) + plan.board).minByOrNull { it.effective }
        return when {
            next == null || Duration.between(now, next.effective) > SCENE_LEAD -> TrainScene.IDLE
            next.cancelled -> TrainScene.CANCELLED
            else -> TrainScene.RUNNING
        }
    }

    private val SCENE_LEAD: Duration = Duration.ofMinutes(30)
}

/** Subtle periodic shift of overlay text (in canvas-width percent) to spread OLED wear. */
internal object BurnIn {
    private val OFFSETS = listOf(
        0.0 to 0.0, 0.18 to 0.0, 0.18 to 0.12, 0.0 to 0.12, -0.18 to 0.12,
        -0.18 to 0.0, -0.18 to -0.12, 0.0 to -0.12, 0.18 to -0.12,
    )
    private val PERIOD: Duration = Duration.ofMinutes(3)

    fun offset(now: Instant): Pair<Double, Double> = OFFSETS[((now.epochSecond / PERIOD.seconds) % OFFSETS.size).toInt()]
}
