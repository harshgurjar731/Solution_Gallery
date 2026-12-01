// Whether the open page has edits that would be lost by leaving it. Kept outside React so it can be
// cleared immediately before an intentional navigation (e.g. after creating or deleting a solution).
let unsaved = false;

export const hasUnsavedChanges = () => unsaved;

export function setUnsavedChanges(value: boolean) {
  unsaved = value;
}
