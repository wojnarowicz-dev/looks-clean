// CLEAN — nothing here may be reported.
//
// A Flutter handler that shows the failure in a snack bar and never names the
// error it caught. `catch (_)` binds nothing a reader can use, so the snack bar
// is the whole trace. `showSnackBar` is Flutter's own way of putting a failure
// on the screen; without it in the trace vocabulary this handler reads as one
// that swallowed the error.

class NotesPage {
  Future<void> saveNote(String id) async {
    try {
      await supabase.from('notes').update({'saved': true}).eq('id', id);
    } catch (_) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not save the note')),
      );
    }
  }
}
