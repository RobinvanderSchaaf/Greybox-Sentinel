export function safeErrorMessage(error: unknown): string {
    if (!(error instanceof Error)) {
        return "Unknown error";
    }

    return error.message
        .replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted database URL]")
        .replace(/token[=:]\s*\S+/gi, "token=[redacted]");
}
