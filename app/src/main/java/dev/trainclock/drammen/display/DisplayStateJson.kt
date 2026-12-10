package dev.trainclock.drammen.display

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/**
 * The JSON the page reads (`window.TrainClock.apply`). Key names must match tools/display/bridge.js;
 * `DisplayStateJsonTest` pins them. Built with the JSON builder, so all text is escaped correctly.
 */
fun DisplayState.toJson(): JsonObject = buildJsonObject {
    put("lightMinute", lightMinute)
    put("monthFraction", monthFraction)
    if (solar != null) putJsonObject("solar") { put("rise", solar.first); put("set", solar.second) }
    put("date", date)
    putJsonObject("clock") { put("time", clockTime); put("period", clockPeriod) }
    putJsonObject("weather") {
        put("kind", weather.kind); put("temp", weather.temp); put("condition", weather.condition); put("detail", weather.detail)
    }
    putJsonObject("card") {
        put("label", card.label); put("minutes", card.minutes); put("info", card.info)
        card.delay?.let { put("delay", it) }
        put("track", card.track); put("leave", card.leave); put("leaveUrgent", card.leaveUrgent)
        put("a11y", card.a11y)
        putJsonArray("tags") { card.tags.forEach { t -> add(buildJsonObject { put("text", t.text); put("kind", t.kind.js) }) } }
    }
    putJsonArray("following") { following.forEach { f -> add(buildJsonObject { put("left", f.left); put("right", f.right) }) } }
    put("followingEmpty", followingEmpty)
    putJsonObject("board") {
        put("open", board.open); put("timerLabel", board.timerLabel); put("timerFraction", board.timerFraction)
        put("featureLabel", board.featureLabel); put("featureTime", board.featureTime); put("featureDetails", board.featureDetails)
        put("featureLeave", board.featureLeave); put("featureLeaveUrgent", board.featureLeaveUrgent); put("featureBy", board.featureBy)
        put("progress", board.progress); put("footer", board.footer); put("rowsEmpty", board.rowsEmpty)
        putJsonArray("notices") { board.notices.forEach { add(it) } }
        putJsonArray("rows") {
            board.rows.forEach { r ->
                add(buildJsonObject {
                    put("time", r.time); put("line", r.line); put("dest", r.destination); put("status", r.status)
                    put("statusClass", r.tone.js); put("track", r.track); put("inText", r.inText); put("cancelled", r.cancelled)
                })
            }
        }
    }
    putJsonObject("env") {
        put("dim", env.dim); put("motion", env.motion.js); put("fps", env.fps); put("density", env.density)
        put("trainLength", env.trainLength.js); put("vehicle", env.vehicle.js); put("scene", env.scene.js); put("delayFlag", env.delayFlag)
        put("shift", buildJsonArray { add(env.shiftX); add(env.shiftY) })
    }
}
