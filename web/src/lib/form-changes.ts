/**
 * What an edit window sends: only the fields that differ from what it held when it opened. A value nobody touched there may
 * have been changed elsewhere since, and must not be written back. The server reads absent as "leave it", empty as "empty it".
 */
export function onlyChanged(now: FormData, opened: FormData | null): FormData {
  if (opened) {
    for (const key of new Set(now.keys())) {
      // getAll: a multiple choice has one entry per ticked box. A saved value the field cannot show (a text in a field that is
      // a number now) reads as empty both times, so it is kept.
      if (now.getAll(key).join() === opened.getAll(key).join()) now.delete(key);
    }
  }
  return now;
}
