package dev.trainclock.drammen.display

/**
 * Everything the display renders, already formatted. Produced once per second by
 * [DisplayStateBuilder] and handed to the web renderer as JSON ([toJson]). The renderer holds
 * no business logic, so this object is the unit-testable contract.
 */
data class DisplayState(
    val lightMinute: Double,
    val monthFraction: Double,
    /** Sunrise and sunset as local minutes of the day. */
    val solar: Pair<Double, Double>?,
    val date: String,
    val clockTime: String,
    val clockPeriod: String,
    val weather: WeatherView,
    val card: CardView,
    val following: List<FollowingLine>,
    val followingEmpty: String,
    val board: BoardView,
    val env: EnvView,
)

/** Colour treatment of a tag; [js] is the CSS class the page uses. */
enum class TagKind(val js: String) { PLAIN(""), ALERT("alert") }

/** Colour treatment of a board row's status; [js] is the CSS class the page uses. */
enum class RowTone(val js: String) { LATE("late"), MUTED("muted") }

enum class Motion(val js: String) { FULL("full"), REDUCED("reduced") }

/** What the decorative train is doing: running across the scene, parked for a cancelled train, or away (no trains soon). */
enum class TrainScene(val js: String) { RUNNING("running"), CANCELLED("cancelled"), IDLE("idle") }
enum class Vehicle(val js: String) { TRAIN("train"), BUS("bus") }
enum class TrainLengthView(val js: String) { SHORT("short"), NORMAL("normal"), UNKNOWN("unknown") }

data class WeatherView(val kind: String, val temp: String, val condition: String, val detail: String)
data class Tag(val text: String, val kind: TagKind = TagKind.PLAIN)
data class CardView(
    val label: String,
    val minutes: String,
    val info: String,
    val delay: String?,
    val track: String,
    val leave: String,
    val leaveUrgent: Boolean,
    val tags: List<Tag>,
    val a11y: String,
)
data class FollowingLine(val left: String, val right: String)
data class BoardRow(
    val time: String,
    val line: String,
    val destination: String,
    val status: String,
    val tone: RowTone,
    val track: String,
    val inText: String,
    val cancelled: Boolean,
)
data class BoardView(
    val open: Boolean,
    val timerLabel: String,
    val timerFraction: Double,
    val featureLabel: String,
    val featureTime: String,
    val featureDetails: String,
    val featureLeave: String,
    val featureLeaveUrgent: Boolean,
    val featureBy: String,
    val progress: Double,
    val notices: List<String>,
    val rows: List<BoardRow>,
    val rowsEmpty: String,
    val footer: String,
)
data class EnvView(
    val dim: Boolean,
    val motion: Motion,
    val fps: Int,
    val density: Double,
    val trainLength: TrainLengthView,
    val vehicle: Vehicle,
    val scene: TrainScene,
    val delayFlag: Int,
    val shiftX: Double,
    val shiftY: Double,
)
