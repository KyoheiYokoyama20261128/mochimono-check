import type { IdGenerator } from '../domain/shared/IdGenerator';

/** UUID v4（crypto.randomUUID）。HTTPS（GitHub Pages）と localhost で使える */
export class UuidGenerator implements IdGenerator {
  generate(): string {
    return crypto.randomUUID();
  }
}
