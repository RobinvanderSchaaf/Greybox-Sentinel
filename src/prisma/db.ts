import { Temporal } from "@js-temporal/polyfill";
import "dotenv/config";
import postgres from "@prisma/orm-postgres/runtime";
import type { Contract } from "../../prisma/contract.d";
import contractJson from "../../prisma/contract.json";
import { requireEnv } from "../utils/env.js";

Object.assign(globalThis, { Temporal });

const databaseUrl = requireEnv("DATABASE_URL");

export const db = postgres<Contract>({
    contractJson,
    url: databaseUrl,
});
