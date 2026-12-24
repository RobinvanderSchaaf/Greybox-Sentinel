import "dotenv/config";

const SNOWFLAKE_PATTERN = /^\d{17,20}$/;

export function requireEnv(name: string): string {
    const value = process.env[name]?.trim();

    if (!value) {
        throw new Error(`Missing required environment variable: ${name}`);
    }

    return value;
}

export function optionalEnv(name: string): string | undefined {
    const value = process.env[name]?.trim();
    return value || undefined;
}

export function requireSnowflakeEnv(name: string): string {
    const value = requireEnv(name);

    if (!SNOWFLAKE_PATTERN.test(value)) {
        throw new Error(`Invalid Discord ID configured for ${name}.`);
    }

    return value;
}

export function optionalSnowflakeEnv(name: string): string | undefined {
    const value = optionalEnv(name);

    if (value && !SNOWFLAKE_PATTERN.test(value)) {
        throw new Error(`Invalid Discord ID configured for ${name}.`);
    }

    return value;
}
