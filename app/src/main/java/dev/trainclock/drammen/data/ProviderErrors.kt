package dev.trainclock.drammen.data

import java.io.IOException
import java.time.Duration

/** Non-2xx response. [retryAfter] is parsed from Retry-After when present (429/503). */
class HttpStatusException(val code: Int, val retryAfter: Duration?, message: String) : IOException(message)

/** The provider answered, but not with data we can use (malformed JSON, missing fields). */
open class ProviderFormatException(message: String) : Exception(message)
