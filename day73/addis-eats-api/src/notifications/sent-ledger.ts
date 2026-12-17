import { Injectable } from "@nestjs/common";

// "Have we already sent this?" The key encodes the RULE, so you can read when a message may go out again without reading any code:
//   order-confirmed:4821                  once, ever
//   order-status:4821:ON_THE_WAY          once per transition
// In memory today (a restart forgets), and a table with a UNIQUE key in Module 5.
//
// claim() checks AND records in one synchronous step, so two calls arriving together cannot both pass (a check-then-send-then-record
// would let both through). A FAILED send releases the claim, so a retry can send. (If the provider accepted the message but the answer
// was lost, a retry can duplicate it: that is what the provider-side idempotency key is for.)
@Injectable()
export class SentLedger {
  private readonly sent = new Set<string>();

  claim(key: string): boolean {
    if (this.sent.has(key)) return false;
    this.sent.add(key);
    return true;
  }

  release(key: string): void {
    this.sent.delete(key);
  }

  has(key: string): boolean {
    return this.sent.has(key);
  }
}
