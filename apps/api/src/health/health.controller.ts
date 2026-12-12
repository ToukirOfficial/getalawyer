import { Controller, Get } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { Public } from "../common/decorators.js";

@Controller("health")
export class HealthController {
  @Public()
  @SkipThrottle()
  @Get()
  health(): { status: "ok" } {
    return { status: "ok" };
  }
}
