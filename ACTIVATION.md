## Device activation preview

Use [Activation keys](https://progen3d.com/activation.html) to start a trial or request the edition. Sign in, complete two-factor verification and select the matching product. Pair only your own request under [Security → Native apps](https://progen3d.com/security). The browser supplies your account’s PG2 product key. Compare the displayed fingerprint and return the five-minute approval to the requesting app. Keep the app open throughout pairing.

Offline editing lasts until the earlier of 30 days or trial expiry. Pair again to renew. Revoke lost devices in Security. Do not paste an API key or share an approval. These builds have no production release signature. Test with copies of projects. Existing installations are separate and should be retained. Export your work before switching builds or expiry.

### Linux GUI · 2026.12.13 preview

Extract the whole archive. Run ./ProGen3D to view the sample, or ./ProGen3D --open /path/to/file.p3d to open a document. Copy grammar retains the source. For image export run the following from the extracted directory.

    ./ProGen3D --open continued/PI-four.p3d --preview-isometric --preview-fit-extents --capture-preview four.ppm

Target Debian 13 amd64, X11/XWayland, OpenGL 4.6. Install the runtime dependencies as needed.

    sudo apt install libjsoncpp26 libxml2 libcurl4t64 libssl3t64 libdbus-1-3 libstdc++6 libgl1 xdg-desktop-portal python3-cryptography python3-keyring python3-secretstorage

Unlock your desktop Secret Service (for example GNOME Keyring). Run ./activate in a terminal, follow the pairing instructions and reopen the app. Without an active Desktop licence the GUI stays in preview mode. It checks device status periodically. Keep the activation directory beside the executable. Expiry does not delete documents.

Includes continued examples, Airflow, built-in part classes and textures. The full research catalogue remains in the source repository. Built via Makefile, C++17, -O1 -DNDEBUG and -Wl,-z,relro,-z,now.
