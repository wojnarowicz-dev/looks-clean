// KNOWN ANSWER 3, RECONSTRUCTED — an account deletion endpoint,
// written as a serverless function.
//
// This is NOT a live check and the suite says so. The defect never reached a
// commit of its own: it was found and fixed inside the commit that introduced
// the file, so there is no revision to check out. What survives is the comment
// the fix left behind, which names it exactly:
//
//     "A read error MUST abort the operation. Previously it landed in
//      `storagePaths = []`, so the failure was indistinguishable from 'this
//      user has no images' — and step 2 silently deleted nothing,
//      leaving files in the bucket after the deleted account."
//
// The shape below is that quotation put back into code. The three neighbouring
// error branches are copied from the file as it stands: each of them ends the
// request with a 500. The select branch is the one that did not.
//
// The consequence is the part worth keeping in mind while reading the rule
// output: nothing here throws, nothing logs an error, and the account deletion
// reports success. The files simply stay in the bucket after the account they
// belonged to is gone — which is the one thing the operation promised to undo.

declare const supabase: any;
declare function jsonResponse(body: unknown, status: number): Response;
declare function extractNoteImagePath(url: string): string | null;
const BUCKET = 'note-images';

export async function deleteAccount(userId: string): Promise<Response> {
  const { data: codeRow, error: codeError } = await supabase
    .from('deletion_codes')
    .select('code_hash')
    .eq('user_id', userId);

  if (codeError) {
    console.error('DELETE FAILED reading code', JSON.stringify(codeError));
    return jsonResponse({ error: 'DELETE_FAILED' }, 500);
  }
  if (!codeRow) return jsonResponse({ error: 'NO_CODE' }, 400);

  // THE DEFECT. A failed read leaves storagePaths empty, which is exactly what
  // a user with no images leaves it as. Step 2 below then deletes nothing, and
  // says nothing, and the request goes on to report success.
  const { data: noteRows, error: notesSelectError } = await supabase
    .from('notes')
    .select('image_url')
    .eq('user_id', userId);

  let storagePaths: string[] = [];
  if (notesSelectError) {
    storagePaths = [];
  } else {
    storagePaths = (noteRows ?? [])
      .map((row: any) => row.image_url as string | null)
      .filter((url: unknown): url is string => typeof url === 'string' && url.trim() !== '')
      .map(extractNoteImagePath)
      .filter((p: unknown): p is string => typeof p === 'string' && p.trim() !== '');
  }

  if (storagePaths.length > 0) {
    const { error: storageError } = await supabase.storage.from(BUCKET).remove(storagePaths);
    if (storageError) {
      console.error('DELETE FAILED storage remove', JSON.stringify(storageError));
      return jsonResponse({ error: 'DELETE_FAILED' }, 500);
    }
  }

  const { error: rowsError } = await supabase.from('notes').delete().eq('user_id', userId);
  if (rowsError) {
    console.error('DELETE FAILED removing rows', JSON.stringify(rowsError));
    return jsonResponse({ error: 'DELETE_FAILED' }, 500);
  }

  const { error: userError } = await supabase.rpc('delete_user', { uid: userId });
  if (userError) {
    console.error('DELETE FAILED removing user', JSON.stringify(userError));
    return jsonResponse({ error: 'DELETE_FAILED' }, 500);
  }

  return jsonResponse({ ok: true }, 200);
}
