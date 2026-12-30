import {Injectable, signal} from '@angular/core';
import type {SearchType} from '@shared/services/search.service';

export interface SearchHistoryEntry {
  query: string;
  type?: SearchType;
}

const STORAGE_KEY = 'search.history';
const MAX_ENTRIES = 10;

/** Recent searches, most recent first. Kept in this browser only. */
@Injectable({
  providedIn: 'root'
})
export class SearchHistoryService {
  private readonly _entries = signal<SearchHistoryEntry[]>(this.read());
  readonly entries = this._entries.asReadonly();

  /** Takes in the searches made in other tabs. */
  refresh(): void {
    this._entries.set(this.read());
  }

  add(query: string, type?: SearchType): void {
    const trimmed = query.trim();
    if (trimmed) {
      this.save([{query: trimmed, type}, ...this.without({query: trimmed, type})].slice(0, MAX_ENTRIES));
    }
  }

  remove(entry: SearchHistoryEntry): void {
    this.save(this.without(entry));
  }

  clear(): void {
    this.save([]);
  }

  /** Reads the storage again, so that the searches of another tab are not overwritten. */
  private without({query, type}: SearchHistoryEntry): SearchHistoryEntry[] {
    return this.read().filter(e => e.type !== type || e.query.toLowerCase() !== query.toLowerCase());
  }

  private read(): SearchHistoryEntry[] {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
      return Array.isArray(stored)
        ? stored.filter(e => typeof e?.query === 'string' && [undefined, 'set', 'brick'].includes(e.type)).slice(0, MAX_ENTRIES)
        : [];
    } catch (e) {
      return []; // corrupted, or no storage (prerender, blocked by the browser)
    }
  }

  private save(entries: SearchHistoryEntry[]): void {
    this._entries.set(entries);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch (e) {
      // ignore storage errors
    }
  }
}
