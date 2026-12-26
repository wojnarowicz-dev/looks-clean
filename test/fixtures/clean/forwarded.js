// CLEAN — nothing here may be reported.
//
// Two shapes that used to be reported as swallowed even though the handler
// hands the failure on.
//
//   * `finish({ error, id: note.id })` uses the error as a shorthand property.
//     `{ error: error }` was already visible; `{ error }` was not, because the
//     grammar spells the shorthand as `shorthand_property_identifier` rather
//     than as an `identifier`.
//   * `if (error) { return Response.json(error); }` is an error branch with no
//     catch binding. The names the condition tests are the bindings, and a
//     branch that returns the error is using it.

async function saveNote(note) {
  try {
    const saved = await db.from('notes').insert(note);
    finish({ id: saved.id });
  } catch (error) {
    finish({ error, id: note.id });
  }
}

async function loadNote(id) {
  const { data, error } = await db.from('notes').select().eq('id', id);
  if (error) {
    return Response.json(error);
  }
  return Response.json(data);
}

module.exports = { saveNote, loadNote };
