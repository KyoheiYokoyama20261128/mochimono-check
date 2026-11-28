import type { Checklist, ChecklistId } from '../../domain/checklist/Checklist';
import type {
  ChecklistChangeEvent,
  ChecklistRepository,
  SkippedDataReport,
} from '../../domain/checklist/ChecklistRepository';

function byCreatedAt(a: Checklist, b: Checklist): number {
  return a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** テスト・開発用。Map で保持する（Checklist はイミュータブルなのでそのまま持てる） */
export class InMemoryChecklistRepository implements ChecklistRepository {
  private readonly checklists = new Map<ChecklistId, Checklist>();
  private readonly listeners = new Set<(event: ChecklistChangeEvent) => void>();

  constructor(initial: readonly Checklist[] = []) {
    for (const c of initial) this.checklists.set(c.id, c);
  }

  async findAll(): Promise<Checklist[]> {
    return [...this.checklists.values()].sort(byCreatedAt);
  }

  async findById(id: ChecklistId): Promise<Checklist | null> {
    return this.checklists.get(id) ?? null;
  }

  async save(checklist: Checklist): Promise<void> {
    this.checklists.set(checklist.id, checklist);
    this.emit({ type: 'saved', id: checklist.id });
  }

  async delete(id: ChecklistId): Promise<void> {
    if (this.checklists.delete(id)) this.emit({ type: 'deleted', id });
  }

  async replaceAll(checklists: Checklist[]): Promise<void> {
    this.checklists.clear();
    for (const c of checklists) this.checklists.set(c.id, c);
    this.emit({ type: 'replacedAll' });
  }

  subscribe(listener: (event: ChecklistChangeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async takeSkippedDataReport(): Promise<SkippedDataReport | null> {
    return null;
  }

  private emit(event: ChecklistChangeEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }
}
