import { useReducer, type SetStateAction } from 'react';

const HISTORY_LIMIT = 100;
type History<T> = { previous: T[]; current: T; next: T[] };
type Action<T> = { kind: 'edit'; value: SetStateAction<T> } | { kind: 'replace'; value: T } | { kind: 'undo' | 'redo' };

function start<T>(current: T): History<T> {
  return { previous: [], current, next: [] };
}

function reduce<T>(history: History<T>, action: Action<T>): History<T> {
  const { current, previous, next } = history;
  switch (action.kind) {
    case 'replace': return start(action.value);
    case 'undo':
      return previous.length ? { previous: previous.slice(0, -1), current: previous[previous.length - 1], next: [current, ...next] } : history;
    case 'redo':
      return next.length ? { previous: [...previous, current], current: next[0], next: next.slice(1) } : history;
    case 'edit': {
      const value = typeof action.value === 'function' ? (action.value as (value: T) => T)(current) : action.value;
      return value === current ? history : { previous: [...previous.slice(1 - HISTORY_LIMIT), current], current: value, next: [] };
    }
  }
}

export function useProjectHistory<T>(initial: T) {
  const [history, dispatch] = useReducer(reduce<T>, initial, start);
  return {
    draft: history.current,
    setDraft: (value: SetStateAction<T>) => dispatch({ kind: 'edit', value }),
    replaceDraft: (value: T) => dispatch({ kind: 'replace', value }),
    undo: () => dispatch({ kind: 'undo' }),
    redo: () => dispatch({ kind: 'redo' }),
    canUndo: history.previous.length > 0,
    canRedo: history.next.length > 0,
  };
}
