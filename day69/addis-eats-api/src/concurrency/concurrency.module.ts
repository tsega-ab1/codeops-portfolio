import { Module } from "@nestjs/common";
import { ConcurrencyDemoController } from "./concurrency-demo.controller.js";

@Module({ controllers: [ConcurrencyDemoController] })
export class ConcurrencyDemoModule {}
