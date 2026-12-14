import type { MotionProject } from './types';

/**
 * Linear undo/redo buffer for whole-project snapshots.
 * Designed for the editor shell: push after each committed mutation.
 */
export class ProjectHistory {
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private limit: number;

  constructor(limit = 80) {
    // Honour the caller's limit; only reject values that cannot keep a seed.
    this.limit = Number.isFinite(limit) ? Math.max(2, Math.floor(limit)) : 80;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  get canUndo(): boolean {
    return this.undoStack.length > 1;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoDepth(): number {
    return Math.max(0, this.undoStack.length - 1);
  }

  get redoDepth(): number {
    return this.redoStack.length;
  }

  /** Seed or replace the current tip without growing redo. */
  seed(project: MotionProject): void {
    this.undoStack = [JSON.stringify(project)];
    this.redoStack = [];
  }

  /** Push a new committed state. Clears redo. */
  push(project: MotionProject): void {
    const json = JSON.stringify(project);
    const tip = this.undoStack[this.undoStack.length - 1];
    if (tip === json) return;
    this.undoStack.push(json);
    if (this.undoStack.length > this.limit) {
      this.undoStack.splice(0, this.undoStack.length - this.limit);
    }
    this.redoStack = [];
  }

  undo(): MotionProject | null {
    if (this.undoStack.length <= 1) return null;
    const current = this.undoStack.pop()!;
    this.redoStack.push(current);
    return JSON.parse(this.undoStack[this.undoStack.length - 1]) as MotionProject;
  }

  redo(): MotionProject | null {
    if (this.redoStack.length === 0) return null;
    const next = this.redoStack.pop()!;
    this.undoStack.push(next);
    return JSON.parse(next) as MotionProject;
  }

  /** Peek current tip without mutating stacks. */
  current(): MotionProject | null {
    const tip = this.undoStack[this.undoStack.length - 1];
    return tip ? (JSON.parse(tip) as MotionProject) : null;
  }
}
