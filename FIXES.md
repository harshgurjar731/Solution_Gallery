# Solution Gallery: fix checklist

Source: the UI review on 2026-12-01 (score **21/40**), plus two setup issues found earlier.

**How to use this list**
- Change `[ ]` to `[x]` only after the fix is made **and** its "Done when" check passes.
- Keep the fix numbers the same. Add new issues at the end of the right section with the next unused number.
- Line numbers are from 2026-12-01 and will move as the code changes.

**Priorities:** P1 = fix before release, P2 = fix next, P3 = improvement.

**Evidence:** *Confirmed* = seen in the running app, measured, or calculated from its colors. *Code* = found in the code but not tested in the app. *Design* = a design recommendation.

---

## P1: Fix before release

### Losing edits
- [x] **1. Keep unsaved Details edits when switching tabs** (*Confirmed*)
  - Problem: edits disappear without a warning when you open another tab and come back.
  - Where: [SolutionEditor.tsx](frontend/src/pages/admin/SolutionEditor.tsx#L118)
  - Done when: an unsaved edit is still there after visiting each of the other tabs.
  - Fixed 2026-12-01: edits stay after visiting Assets, Access and Preview. Tabs with unsaved changes show an amber dot.
- [x] **2. Keep unsaved Access changes when switching tabs** (*Confirmed*)
  - Problem: access changes disappear without a warning when you open another tab and come back.
  - Where: [SolutionEditor.tsx](frontend/src/pages/admin/SolutionEditor.tsx#L132), [AccessTab.tsx](frontend/src/pages/admin/editor/AccessTab.tsx#L117)
  - Done when: unsaved access changes are still there after visiting each of the other tabs.
  - Fixed 2026-12-01: changes stay after visiting Details, Assets and Preview. Deleted assets are removed from unsaved selections.
- [x] **3. Warn before leaving the editor with unsaved changes** (*Code*)
  - Problem: there's no warning when you follow a link, refresh or close the browser tab.
  - Where: [SolutionEditor.tsx](frontend/src/pages/admin/SolutionEditor.tsx), [main.tsx](frontend/src/main.tsx)
  - Note: React Router's `useBlocker` doesn't work with `BrowserRouter`, so the app now uses `createBrowserRouter`.
  - Done when: all three actions show a warning if there are unsaved Details or Access changes, and none do after saving.
  - Fixed 2026-12-01: warnings work for links, the Back button and signing out. The test browser hides refresh and close warnings, so the project owner checked in their own browser and confirmed that the warning appears. Automated browser checks showed that the app asks for this warning for unsaved Details and Access changes, but not once there are no unsaved changes.
- [x] **4. Stop Discard from bringing back old text after saving** (*Confirmed*)
  - Problem: **Save changes** and **Discard** stay available after a save. Discard puts the old text back in the form, so saving again would overwrite the new version.
  - Where: [DetailsTab.tsx](frontend/src/pages/admin/editor/DetailsTab.tsx#L58)
  - Done when: after a save, **Save changes** is disabled and **Discard** is hidden. After another edit, Discard restores the latest saved version.
  - Fixed 2026-12-01: this also works when the server reorders tags, when the solution is unpublished, and when someone types during a save.
- [x] **34. Keep edits when the session expires** (*Confirmed*)
  - Problem: if the session has expired, clicking **Save changes** opens the sign-in page without a warning, and the edits are lost.
  - Where: [auth.tsx](frontend/src/lib/auth.tsx), [App.tsx](frontend/src/App.tsx), [SessionExpiredDialog.tsx](frontend/src/components/SessionExpiredDialog.tsx)
  - Done when: after the session expires, the same user can sign in again and still has their unsaved Details and Access changes. A different user can't see them.
  - Fixed 2026-12-01: a full-screen sign-in page covers the editor until the same user signs in again. This was tested with a session that really expired. If a different user signs in, even from another tab, the page resets and the draft is gone. Drafts aren't written to browser storage, so refreshing or closing the page still loses them.

### Errors that look like missing content
For fixes 5–7, also check that an empty result still shows the normal empty page.

- [x] **5. Show an error and Try again in the gallery** (*Confirmed*)
  - Problem: a server error shows "No solutions shared with you yet" and "0 solutions."
  - Where: [GalleryPage.tsx](frontend/src/pages/user/GalleryPage.tsx#L166)
  - Done when: a failed load shows an error instead of those messages, and **Try again** reloads the gallery.
  - Fixed 2026-12-01: this also works offline and reloads the project filters. If a refresh fails, solutions already on the page stay there.
- [x] **6. Show an error and Try again in the solutions list** (*Confirmed*)
  - Problem: a server error shows "No solutions yet" and zero counts.
  - Where: [SolutionsPage.tsx](frontend/src/pages/admin/SolutionsPage.tsx#L90)
  - Done when: a failed load shows an error instead of that message and the zero counts, and **Try again** reloads the list.
  - Fixed 2026-12-01: this also works offline, and the list reloads when the connection returns. If there are no solutions and the projects fail to load, the page no longer says "Create a project first."
- [x] **7. Show an error and Try again on the dashboard** (*Confirmed*)
  - Problem: after a server error, the loading placeholders never go away.
  - Where: [Dashboard.tsx](frontend/src/pages/admin/Dashboard.tsx#L72)
  - Done when: a failed load replaces the placeholders with an error, and **Try again** reloads the dashboard.
  - Fixed 2026-12-01: this also works offline and reloads the storage banner.
  - For fixes 5-7: if a page's code can't be downloaded, such as when the server is down, a clear error with **Try again** replaces React Router's technical error page ([PageError.tsx](frontend/src/components/PageError.tsx)).

### Misleading customer view
- [x] **8. Correct the Customer view card** (*Confirmed*)
  - Problem: it says it shows the gallery "exactly as your audience does." In the test, the admin saw 7 solutions, but the audience had access to 2.
  - Where: [AdminLayout.tsx](frontend/src/components/layout/AdminLayout.tsx#L50)
  - Done when: the card says it opens the admin view and no longer says it matches what customers see. Fix 31 covers a true customer view.
  - Fixed 2026-12-01: the card is now called **Admin view**. It says it shows every published solution, and tells admins to use a solution's Preview tab to check what an audience sees.

### Accidental deletion
- [x] **9. Focus Cancel first in delete dialogs** (*Confirmed for deleting a solution; Code for the others*)
  - Problem: **Delete** is already focused, so one extra Enter press can permanently delete a solution and its files. The same shared dialog is used for assets and on the Projects, Roles, Settings and Users pages.
  - Where: [Modal.tsx](frontend/src/components/ui/Modal.tsx#L133)
  - Done when: every destructive confirmation opens with **Cancel** focused, and pressing Enter straight away changes nothing.
  - Fixed 2026-12-01: checked by pressing Enter when deleting a solution, asset, project, role or user, and when resetting a password or the storage settings. Dialogs also replace three browser popups: signing out with unsaved changes, switching accounts after the session expires, and replacing a description with an uploaded file.
- [x] **10. Give every dialog an accessible name** (*Confirmed for deleting a solution; Code for the asset viewer*)
  - Problem: a screen reader may not announce what a dialog is for, including which item will be deleted.
  - Where: [Modal.tsx](frontend/src/components/ui/Modal.tsx#L76), [AssetViewer.tsx](frontend/src/components/AssetViewer.tsx)
  - Done when: each dialog's accessible name matches its visible title, including delete dialogs and the asset viewer.
  - Fixed 2026-12-01: every dialog gets its name from its visible title. The type check rejects any dialog made with the shared `Modal` that has no name. This was checked in the page's code, but not with a screen reader (see C7).

---

## P2: Fix next

### Phones
- [x] **11. Keep the account menu on screen for admins** (*Confirmed*)
  - Problem: at 390px wide, **Admin console** still appears and pushes the account menu off screen (409–453px). The button's `inline-flex` style overrides `hidden`.
  - Where: [AppShell.tsx](frontend/src/components/layout/AppShell.tsx#L22), [Button.tsx](frontend/src/components/ui/Button.tsx#L10)
  - Done when: at 390px, the theme and account buttons are fully visible, and gallery pages don't scroll sideways. Admins can still reach the admin console from the account menu.
  - Fixed 2026-12-01: checked at 390px and 320px. On phones, **Admin console** is in the account menu.
- [x] **12. Make resources easier to reach on phones** (*Confirmed*)
  - Problem: with the sample description, they start about 3,150px down, almost four phone screens.
  - Where: [SolutionViewer.tsx](frontend/src/components/SolutionViewer.tsx#L185)
  - Done when: on a phone, resources appear before the description, or a link above the description goes straight to them.
  - Fixed 2026-12-01: below 1024px wide, a **Resources** button above the description goes straight to the resources and moves keyboard focus there.
- [x] **13. Show download buttons on touchscreens** (*Confirmed*)
  - Problem: the 32px buttons are invisible but still clickable, so people could miss them or tap them by accident.
  - Where: [SolutionViewer.tsx](frontend/src/components/SolutionViewer.tsx#L63)
  - Done when: on touchscreens, allowed downloads have a visible button of at least 44×44px. The button doesn't appear when downloads aren't allowed.
  - Fixed 2026-12-01: the buttons are always visible and 44×44px on any device with a touchscreen, including touchscreen laptops. A customer without download access sees the resources but no download buttons.

### Wrong times
- [ ] **14. Include the time zone in API dates** (*Confirmed with SQLite*)
  - Problem: new activity shows as "6 hours ago." The API leaves out the time zone, so times are 5½ hours off in India.
  - Where: [schemas.py](backend/app/schemas.py), [stats.py](backend/app/routers/stats.py), [models.py](backend/app/models.py#L26)
  - Done when: every API date includes UTC (`Z` or `+00:00`), new activity shows the right time, and a test covers it. Check PostgreSQL too (see C6).
  - Status 2026-12-01: **the code is done, but one check is left.** One database date type ([models.py](backend/app/models.py)) now makes every date UTC, and [tests](backend/tests/test_utc_dates.py) cover the API dates. The main test failed before the fix. New items show "just now" with SQLite. A test simulates the times PostgreSQL returns, but there was no PostgreSQL to test with. **Once C6 is done, tick this fix.**

### Color contrast
Small text needs a contrast ratio of at least **4.5:1**. For fixes 15–17, check light and dark mode. The current numbers are for light mode only.

- [x] **15. Make project labels easier to read** (*Confirmed*)
  - Problem: the five label colors checked have a contrast of only 2.0–4.0:1.
  - Where: [Misc.tsx](frontend/src/components/ui/Misc.tsx#L57)
  - Done when: label text reaches 4.5:1 for every color admins can choose.
  - Fixed 2026-12-01: labels use normal text with a colored dot. They were checked in all 12 colors, plus yellow, white and black, in light and dark mode.
- [x] **16. Make the Admin view card text easier to read (previously the Customer view card)** (*Confirmed*)
  - Problem: the small text has a contrast of about 2.7–3.5:1.
  - Where: [AdminLayout.tsx](frontend/src/components/layout/AdminLayout.tsx#L51)
  - Done when: all text on the card, including its button, reaches 4.5:1.
  - Fixed 2026-12-01: the card has a plain background, and all its text passes in light and dark mode.
- [x] **17. Make gradient button text easier to read** (*Confirmed*)
  - Problem: white text on the gradient has a contrast of 3.5–4.5:1, just below the minimum even at its best.
  - Where: [Button.tsx](frontend/src/components/ui/Button.tsx#L14), [index.css](frontend/src/index.css#L125)
  - Done when: the text reaches 4.5:1 across the whole button, including on hover. Also check other small text on this gradient.
  - Fixed 2026-12-01: main buttons are now solid indigo. Their text contrast is 6.3:1, or 7.9:1 on hover. Pale gray text, required-field stars, amber labels and file-type labels are also easier to read. All the text measured on sign-in, the gallery, a solution, the dashboard, the solutions list and the four editor tabs passes in both modes. Disabled controls weren't measured.

### Keyboard and screen readers
- [x] **18. Make tabs work properly with keyboards and screen readers** (*Confirmed: no linked panels; Code: no arrow-key support*)
  - Problem: the editor tabs have no linked panels or arrow-key support. The solutions list uses the same tabs as filters.
  - Where: [Misc.tsx](frontend/src/components/ui/Misc.tsx#L144), [SolutionEditor.tsx](frontend/src/pages/admin/SolutionEditor.tsx#L118), [SolutionsPage.tsx](frontend/src/pages/admin/SolutionsPage.tsx#L50)
  - Done when: editor tabs are linked to their panels and support the arrow, Home and End keys. The solutions list filters are either proper tabs or labeled as filter buttons.
  - Fixed 2026-12-01: checked with real key presses. Every editor tab is linked to its panel. The solutions list now uses labeled filter buttons. This hasn't been checked with a screen reader (see C7).

### Focus and visual design
- [x] **19. Make Save changes the main action** (*Confirmed*)
  - Problem: **Generate with AI** stands out more than **Save changes**.
  - Where: [DetailsTab.tsx](frontend/src/pages/admin/editor/DetailsTab.tsx#L187)
  - Done when: **Save changes** (or **Create solution**) is the most prominent action in the Details form.
  - Fixed 2026-12-01: it's the only solid-color button on the Details tab. **Publish** is now an outline button.
- [x] **20. Reduce the number of actions shown on the Details tab** (*Confirmed*)
  - Problem: page, AI, layout and save actions all compete for attention.
  - Where: [SolutionEditor.tsx](frontend/src/pages/admin/SolutionEditor.tsx), [DetailsTab.tsx](frontend/src/pages/admin/editor/DetailsTab.tsx)
  - Done when: related or less-used actions are grouped, no group shows more than four choices at once, and every action is still available.
  - Fixed 2026-12-01: **More** contains Open in gallery and Delete. **Add or improve** contains Upload .md and the AI actions. Both menus work with a keyboard and stay on screen on phones.
- [x] **21. Show solutions sooner in the gallery** (*Confirmed*)
  - Problem: at 1440×900, the banner is 347px tall, and the first solution starts 533px down the page.
  - Where: [GalleryPage.tsx](frontend/src/pages/user/GalleryPage.tsx#L105)
  - Done when: the banner is shorter, search is still easy to find, and the first solution starts within 350px of the top at 1440×900.
  - Fixed 2026-12-01: a compact header replaces the banner. At 1440×900, the first solution starts 249px down the page (it was 533px).
- [x] **22. Give the gallery and sign-in pages a more distinctive look** (*Design*)
  - Problem: the purple-pink gradients, gradient headlines, glows and glass effects could belong to almost any product.
  - Where: [GalleryPage.tsx](frontend/src/pages/user/GalleryPage.tsx#L113), [LoginPage.tsx](frontend/src/pages/LoginPage.tsx#L55), [index.css](frontend/src/index.css#L125)
  - Done when: you approve the new look, and both pages use it consistently in light and dark mode. Decide D1 and D3 first.
  - Fixed 2026-12-01: the project owner approved the new look from screenshots. The **quiet showroom** look uses plain backgrounds and one solid indigo color, so the solution covers stand out. The gradients, glows and glass effects that were shared styles are gone from the whole app. Sign-in and the gallery were checked in light and dark mode.

---

## P3: Improvements

- [x] **23. Show the correct storage location on the dashboard** (*Confirmed*)
  - Problem: it always says "in Blob Storage," even when files are stored locally.
  - Where: [Dashboard.tsx](frontend/src/pages/admin/Dashboard.tsx#L84)
  - Done when: the label matches the storage in use, both local and Azure.
  - Fixed 2026-12-01: it says "on this server" or "in Azure Blob Storage". If the location can't be loaded, it shows only the size. The Azure label was checked with a simulated response.
- [x] **24. Help admins when the gallery is empty** (*Confirmed*)
  - Problem: admins are told to wait for an administrator to give them access.
  - Where: [GalleryPage.tsx](frontend/src/pages/user/GalleryPage.tsx#L169)
  - Done when: admins see how to create or publish a solution, with a link. Other users still see the access message.
  - Fixed 2026-12-01: admins see how to publish a solution, with a link to the solutions list.
- [x] **25. Handle AI buttons when AI isn't set up** (*Confirmed*)
  - Problem: **Generate with AI** and **Improve with AI** still appear without a Mistral key.
  - Where: [DetailsTab.tsx](frontend/src/pages/admin/editor/DetailsTab.tsx#L183)
  - Done when: without a key, the buttons are hidden, or are disabled with a visible reason. They still work when a key is set.
  - Fixed 2026-12-01: without a key, both AI actions stay in the menu but can't be used, and the menu says why. The menu was also checked with AI turned on (simulated). Creating text with a real key wasn't tested.
- [x] **26. Help people who can't sign in** (*Confirmed*)
  - Problem: the sign-in page doesn't say what to do if you forget your password.
  - Where: [LoginPage.tsx](frontend/src/pages/LoginPage.tsx#L133)
  - Done when: the page explains how to get a password reset.
  - Fixed 2026-12-01: it tells people to ask their administrator for a password reset or a new account.
- [x] **27. Add sorting to the solutions list** (*Code*)
  - Where: [SolutionsPage.tsx](frontend/src/pages/admin/SolutionsPage.tsx)
  - Done when: admins can sort by name and last updated, and sorting works with search and filters.
  - Fixed 2026-12-01: admins can sort by name or last updated, in either order, with search and filters. Numbers sort naturally, so "Solution 2" comes before "Solution 10".
- [x] **28. Add bulk actions to the solutions list** (*Code*)
  - Where: [SolutionsPage.tsx](frontend/src/pages/admin/SolutionsPage.tsx)
  - Done when: admins can select several solutions, publish or unpublish them together, and see any that failed.
  - Fixed 2026-12-01: admins can select solutions, then publish or unpublish them. Anything that fails is named and stays selected to try again. This was checked with a real server error. Solutions hidden by a filter or search don't change.
- [x] **29. Let admins set access for several solutions at once** (*Code*)
  - Problem: audience access can only be set one solution at a time.
  - Where: [AccessTab.tsx](frontend/src/pages/admin/editor/AccessTab.tsx), [solutions.py](backend/app/routers/solutions.py)
  - Done when: admins can give an audience access to several solutions at once. They see a summary before saving, and existing access for other audiences doesn't change.
  - Fixed 2026-12-01: select solutions, then choose **Give access**. The summary uses the same server code that saves the access. Existing access never changes, even for the same audience, so hidden files stay hidden. If anything goes wrong, nothing is saved. It also warns when direct access could let someone see more than their role does. [Tests](backend/tests/test_audiences.py) cover these rules.
- [x] **30. Simplify technical wording** (*Confirmed*)
  - Problem: the editor shows storage paths and wording such as `content/description.md`.
  - Where: [SolutionEditor.tsx](frontend/src/pages/admin/SolutionEditor.tsx), [DetailsTab.tsx](frontend/src/pages/admin/editor/DetailsTab.tsx), [AssetsTab.tsx](frontend/src/pages/admin/editor/AssetsTab.tsx)
  - Done when: the main screens use plain language, and any technical details people need are in a secondary place.
  - Fixed 2026-12-01: the editor and Projects page use plain language. The storage folder is now under **Storage details** on the Assets tab. Server errors without their own message now use plain wording too.
- [x] **31. Add a true customer view of the whole gallery** (*Design*)
  - Problem: the existing preview uses an audience's real permissions, but only covers one solution at a time.
  - Where: [gallery.py](backend/app/routers/gallery.py), [services.py](backend/app/services.py#L201), [GalleryPage.tsx](frontend/src/pages/user/GalleryPage.tsx)
  - Done when: admins can view the gallery and its solutions as a role or user, with that audience's exact access, and can always see whose view it is. Only admins can use it, and tests cover the permissions.
  - Fixed 2026-12-01: admins choose a role or user under **View as** in the gallery. A bar stays on screen showing whose view it is, including after refreshing, following links or opening a new tab. Missing, inactive or invalid audiences show an error, never the admin's view. Share links leave the audience out, and these views don't count in the statistics. [Tests](backend/tests/test_audiences.py) compare these views with what each person really sees, and check that only admins can use them.
- [x] **35. Keep the cursor in place when editing a gallery search** (*Confirmed*)
  - Problem: typing in the middle of the search text moves the cursor to the end. This also happened before fixes 1–4.
  - Where: [GalleryPage.tsx](frontend/src/pages/user/GalleryPage.tsx)
  - Done when: the cursor stays in place when editing the middle of the text. Search links, Back and Forward still show the right search.
  - Fixed 2026-12-01: checked with real typing and deleting. Search links, Back and Forward still work.

---

## Setup and security
These aren't UI issues, but they came up earlier.

- [ ] **32. P2: Reject the example secret key in production** (*Code*)
  - Problem: the production check rejects keys starting with `change-me`, but accepts the public `replace-with-64-random-characters` value from `.env.example`.
  - Where: [main.py](backend/app/main.py#L26), [.env.example](.env.example#L5)
  - Done when: production won't start with the built-in key, the example key or an empty key. Tests cover all three, and a strong custom key still works.
- [x] **33. P3: Fix the backend command in the README** (*Confirmed*)
  - Problem: after packages are installed, `--reload` can restart the backend repeatedly because it also watches `.venv`.
  - Where: [README.md](README.md#L117)
  - Done when: the command includes `--reload-dir app`.
  - Fixed 2026-12-01: the command now includes `--reload-dir app`.

---

## Decisions for you
Tick these when you've decided. If the answer is yes, add a numbered fix.

- [x] **D1.** Should the gallery open with a featured solution instead of a greeting? Decide this before fixes 21 and 22. **Decided 2026-12-01: no, use a compact header.**
- [ ] **D2.** Should **Present** cover the whole pitch, including decks? It currently makes only the video player full screen ([SolutionViewer.tsx](frontend/src/components/SolutionViewer.tsx#L105)).
- [x] **D3.** Should each customer's branding stand out more than the app's purple? Decide this before fix 22. **Decided 2026-12-01: no, use one look for the whole app.**
- [ ] **D4.** Should admins have to type a solution's name before deleting it? This would be in addition to fix 9.

---

## Still to check
These haven't been tested, so they **aren't confirmed problems**. Tick each one after checking it, and add a numbered fix for any problem you find.

- [ ] **C1.** Review the Projects, Users, Roles, Settings, Account and AI screens.
- [ ] **C2.** Check the remaining screens on phones and in dark mode, including dark-mode contrast.
- [ ] **C3.** Sign in as a customer and check that they see only the solutions, assets and downloads they should.
- [ ] **C4.** Play real videos, and open and download real documents.
- [ ] **C5.** Test uploads, viewing and downloads with Azure Blob Storage.
- [ ] **C6.** Check whether PostgreSQL has the time problem in fix 14.
- [ ] **C7.** Test the main tasks with a screen reader and using only the keyboard. Include the account menu, phone admin menu, and dialog names and messages (fix 10).
- [ ] **C8.** Change an audience's access without adding or removing audiences, save it, and open Preview again straight away. The code suggests it could show the old access for up to 30 seconds ([PreviewTab.tsx](frontend/src/pages/admin/editor/PreviewTab.tsx#L18)).
- [ ] **C9.** Get Impeccable's engine working, then run its detector, which couldn't run during the review.
- [ ] **C10.** After the fixes, run the Impeccable critique again and compare the score with 21/40. The first score had no detector results, so it's only a rough comparison.
