# Running AppImage files on Ubuntu 24.04 and newer (AppArmor restrictions on user namespaces)

Starting with Ubuntu 24.04 (and any distribution that has enabled the `kernel.apparmor_restrict_unprivileged_userns=1` restriction),
unprivileged **user namespaces** are no longer allowed by default except for programs that have an AppArmor profile
permitting it. Electron-built AppImage files need this type of namespace to run their Sandbox,
so an error like the following may appear:

```text
FATAL:setuid_sandbox_host.cc(...) The SUID sandbox helper binary was found, but is not configured correctly.
```

Or a message about `namespace sandbox` / `userns`.

## Preferred solution: use the DEB package or Flatpak

- **Ubuntu / Debian:** install the `2-Password-Linux-amd64.deb` package (it usually includes a suitable AppArmor profile
  from electron-builder) or Flatpak if available:

    ```bash
    sudo apt install ./2-Password-Linux-amd64.deb
    flatpak install --user ./2-Password-Linux-x86_64.flatpak
    ```

- Flatpak runs inside its own environment and does not need user namespaces from the host system in the same way.

## Solution for the AppImage: a local AppArmor profile

Create the file `/etc/apparmor.d/two-password` (requires root privileges), adjusting the path to match the AppImage's location:

```text
abi <abi/4.0>,
include <tunables/global>

profile two-password "/home/*/Applications/2-Password-Linux-x86_64.AppImage" flags=(unconfined) {
  userns,

  include if exists <local/two-password>
}
```

Then load it:

```bash
sudo apparmor_parser -r /etc/apparmor.d/two-password
```

After that, run the AppImage as usual:

```bash
chmod +x 2-Password-Linux-x86_64.AppImage
./2-Password-Linux-x86_64.AppImage
```

> Note: If you move the file to a different path, update the path inside the file and reload it. This profile grants
> only the specified executable permission to create a user namespace without disabling the restriction system-wide.

## Temporary workaround (not recommended)

You can run the file with the Sandbox disabled:

```bash
./2-Password-Linux-x86_64.AppImage --no-sandbox
```

This reduces security, so using the DEB package, Flatpak, or the AppArmor profile above is preferable.

## Ubuntu 22.04 and libfuse2

On some older versions you may need the FUSE 2 package to run the AppImage:

```bash
sudo apt install libfuse2
```

Or extract the contents and run it without FUSE:

```bash
./2-Password-Linux-x86_64.AppImage --appimage-extract-and-run
```
