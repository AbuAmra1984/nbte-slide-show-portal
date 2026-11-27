# NBTE Slide Show Portal: Administrator Guide

This guide is for the Super Administrator, the Media Team and ICT Staff. No technical knowledge is needed.

**Addresses**
- Public slideshow: `https://<portal>/screen`. Open it on each smart screen.
- Staff portal: `https://<portal>/admin`. You sign in at `/login`.

**Who can do what**

| | Super Administrator | Media Team | ICT Staff |
|---|:-:|:-:|:-:|
| Create, edit, upload, reorder, publish and schedule activities | ✅ | ✅ | ✅ |
| Delete activities and files | ✅ | ✅ | ✅ |
| Invite, deactivate and delete staff | ✅ | — | — |
| Replace the two permanent slide photos | ✅ | — | — |
| View the audit log | ✅ | — | — |

---

## 1. First-time setup (Super Administrator, done once)
1. ICT invites your email from the Supabase dashboard and runs the bootstrap step (README §3.3).
2. Open the email **“You have been invited”** and click the link. It works once and expires after a short time.
3. On the portal page **Create your password**, choose a password of at least 10 characters. Nobody else ever sees it.
4. You land on the **Dashboard**.

## 2. Adding staff (Super Administrator)
1. Go to **Users**, then **Invite staff member**.
2. Enter the person's **full name** and **email**, and choose **Media Team** or **ICT Staff**.
3. Press **Send invitation**. They receive an email link to set their own password, and appear as **Invitation pending** until they sign in.

| To… | Do this |
|---|---|
| Resend a lost or expired invitation | **Resend invite** (or **Send reset link** for people who have signed in before) |
| Change someone's role | Use the role drop-down in their row |
| Remove access | **Deactivate**. They are blocked immediately and their content stays. |
| Restore access | **Reactivate** |
| Delete an account permanently | Deactivate first, then **Delete** and type their email to confirm. Their activities are kept. |

> The portal never creates, displays or emails passwords. Everyone sets their own through a secure link.

## 3. Permanent slides (Super Administrator)
The slideshow always opens with:
1. **Welcome to NBTE**
2. **Promoting Quality Technical Education**

Their order and titles are locked. To change the photograph:
1. Go to **Permanent slides**, then **Replace photo** on the slide, and choose a JPEG, PNG or WEBP. Landscape 16:9 at 1920×1080 or larger works best.
2. Fill in **Image description** (for example, “NBTE headquarters, Kaduna”) and press **Save description**.
3. **Use designed slide** removes the photo and shows the built-in green NBTE design. The previous photo is kept, so ICT can restore it.

The screens pick up the change within about 5 minutes.

## 4. Creating an activity (all staff)
1. Go to **Add activity**.
2. Fill in:
   - **Title** (required): keep it short and clear.
   - **Short story**: one or two sentences, readable from across the room.
   - **Event date** (required) and **Location** (optional).
   - **Seconds per item**: how long each photo or document page stays on screen (3–120). Videos always play to the end.
3. Drag files onto **Media batch**, or click to browse. You can add many at once:
   - Photos: JPEG, PNG, WEBP
   - Documents: PDF (each page becomes a slide)
   - Word and PowerPoint: DOC, DOCX, PPT, PPTX. These are converted to pages automatically.
   - Videos: MP4, MOV, WEBM (default limit 180 seconds)
   - Size limit: shown on the upload box (default 50 MB per file)
4. Watch each file's status: **Preparing → Uploading (with %) → Processing → Ready**.
   - If a file shows **Failed**, read the message and press **Retry**. Other files are not affected.
   - Remove a file with the bin icon.
5. Add an optional **caption** to any file. It saves when you click away.
6. **Drag the handle** (⋮⋮) to set the order of files.
7. Choose **Draft** or **Published** under *Publishing* and press **Save activity**.

> If you drop files before saving, the portal saves a draft for you first. You need a title and date for that.

## 5. Publishing and scheduling
- **Published** with no schedule: shows on the screens within about 5 minutes.
- **Show from / Hide after**: entered in West Africa Time (Lagos). The activity goes live and comes off automatically. The badge reads **Scheduled** before it starts and **Expired** afterwards.
- **Unpublish** takes it off the screens but keeps everything.
- **Activities** page: drag rows to change the order batches play in. On a phone, use the ↑ ↓ buttons.
- An activity with files still **Processing** waits until they are ready, so a half-finished batch never plays.

## 6. The smart screen
- Open `/screen` in the screen's browser and press **F** (or the ⛶ button) for full screen.
- Move the mouse or tap to show the controls. They hide after a few seconds.

| Control | Key |
|---|---|
| Previous / Next | ← / → |
| Pause / Play | Space |
| Restart from slide 1 | R |
| Mute / Unmute | M |
| Full screen | F |

- The clock always shows Lagos time, even if the device clock or timezone is wrong (it syncs with the server).
- If the network drops, an amber **Offline — retrying** label appears and the screen keeps cycling.

## 7. Troubleshooting

| Problem | What to do |
|---|---|
| Invitation link says “can't be used” | Links expire and work once. Super Administrator: **Resend invite**. |
| “Document conversion is not configured” | Export the Word/PowerPoint file to PDF and upload the PDF, or ask ICT to configure the converter (see `DOCUMENT_CONVERSION.md`). |
| “The file content does not match its type” | The file was renamed (e.g. a .png that is really something else). Re-export or re-save it properly. |
| Video rejected as too long | Trim it to under the limit, or ask ICT to raise `MAX_VIDEO_SECONDS`. |
| MOV video will not play on the screen | Some MOV files use codecs browsers cannot play. Export as MP4 (H.264). |
| Upload stuck or failed after a network drop | Press **Retry** on that file. Successful files are already saved. |
| Activity not showing on the screen | It must be **Published**, inside its schedule (badge = **Live**), with at least one **Ready** file. Wait up to 5 minutes, or press **R** on the screen. |
| “Your account has been deactivated” | Contact the Super Administrator. |
| Forgot password | **Forgot password?** on the sign-in page. The link expires in one hour. |

Every publication, user change, slide replacement and deletion is recorded in **Audit log** (Super Administrator).
