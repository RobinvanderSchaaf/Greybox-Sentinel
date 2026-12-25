/// <reference types="node" />
import "dotenv/config";
import { definePrismaConfig } from "prisma/config";
import {
  defineConfig as ormConfig,
  prisma7Schema,
} from "@prisma/orm-postgres/config";
import process from "process";

export default definePrismaConfig({
  orm: ormConfig({
    contract: prisma7Schema("prisma/schema.prisma"),
    db: {
      connection: process.env["DIRECT_URL"]?.trim() || process.env["DATABASE_URL"]!,
    },
  }),
});
