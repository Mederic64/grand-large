# Privacy

Grand Large is a browser-based tool. It does not require an account, connect to OPTC, send telemetry, or access an in-game account. The source-only build contains no data from another player's collection and disables network requests in its Content Security Policy.

Selected screenshots and backups are processed by the browser. The app can store the inventory, instance IDs, names, notes, images, identification signatures, levels, upgrade status, reservations, imported filenames, and maintenance history in IndexedDB and local preferences. Storage depends on the browser and file origin. Other people with access to your device or exported files may be able to read them.

Downloaded JSON, ZIP, and ODS files may include private inventory records, filenames, original screenshots and archived copies. A lightweight backup may still contain some images and all inventory metadata. Do not consider it anonymized. Do not commit backups, screenshots, local training datasets, resource packs, or generated private builds to Git. Keep private backups securely and delete local storage using your browser's site-data settings if appropriate.

Opening an external documentation link contacts that website. The application does not automatically request external resources in this source-only edition. User-supplied resource packs are read locally by the build tool. If you choose to serve the app with a development server, bind to the loopback interface unless you deliberately want to expose it to other devices.

When reporting a problem, use invented character data and synthetic images. Do not post your private game identifiers, real name, email, personal files or save data. Git commit author information is separate from application data; choose a public nickname and a GitHub-provided noreply email if you wish to avoid revealing your personal email address.
