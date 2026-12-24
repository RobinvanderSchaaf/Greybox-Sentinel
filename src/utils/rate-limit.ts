type Bucket = {
    timestamps: number[];
};

const buckets = new Map<string, Bucket>();

export type RateLimitResult = {
    allowed: boolean;
    retryAfterMs: number;
};

export function consumeRateLimit(
    key: string,
    limit: number,
    windowMs: number
): RateLimitResult {
    const now = Date.now();
    const bucket = buckets.get(key) ?? { timestamps: [] };

    bucket.timestamps = bucket.timestamps.filter(
        (timestamp) => now - timestamp < windowMs
    );

    if (bucket.timestamps.length >= limit) {
        const oldest = bucket.timestamps[0] ?? now;
        const retryAfterMs = Math.max(0, windowMs - (now - oldest));

        buckets.set(key, bucket);

        return {
            allowed: false,
            retryAfterMs,
        };
    }

    bucket.timestamps.push(now);
    buckets.set(key, bucket);

    return {
        allowed: true,
        retryAfterMs: 0,
    };
}

setInterval(() => {
    const now = Date.now();

    for (const [key, bucket] of buckets) {
        bucket.timestamps = bucket.timestamps.filter(
            (timestamp) => now - timestamp < 15 * 60 * 1000
        );

        if (bucket.timestamps.length === 0) {
            buckets.delete(key);
        }
    }
}, 5 * 60 * 1000).unref();
