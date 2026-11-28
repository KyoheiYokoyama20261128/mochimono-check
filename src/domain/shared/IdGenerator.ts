/** ID 採番の抽象。本番は UuidGenerator（crypto.randomUUID）。 */
export interface IdGenerator {
  generate(): string;
}
