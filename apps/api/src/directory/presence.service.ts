import { Injectable } from "@nestjs/common";

/**
 * Which lawyers can take a call right now (PRD 5.3). The online switch arrives with talk now;
 * until then nobody is online, and the directory already asks here.
 */
@Injectable()
export class PresenceService {
  async onlineLawyerIds(): Promise<Set<string>> {
    return new Set();
  }
}
