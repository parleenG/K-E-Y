# MAX companion integration

The K.E.Y. frontend now mounts the user-provided expressive capsule companion as a separate React widget. Its default display name is **MAX**; each browser profile can rename the companion, with the preference stored in local storage.

## Included
- Floating, draggable capsule character with expressive two-handed guidance gestures.
- Context bubble and chat drawer.
- Navigation guidance for the main K.E.Y. workspace pages.
- Browser speech synthesis and optional browser speech recognition.
- Dock/wake, mute, theme, accessory and gift interactions.
- window.KeyBot SDK: registerGuide, guideTo, findAndGuide, speak, setExpression, openChat, closeChat and setName.

## Deliberately excluded from the demo
The standalone demo's fake provider connection, sample provider metrics, demo API-key autofill, instant Pro unlock and DOM-scraped multi-page report crawler are not ported. They are not real K.E.Y. operations. A real KEY Pro crawler must be implemented separately against authenticated, workspace-scoped backend APIs and real subscription entitlements.

## Preference storage
The companion name, visual theme, accessories, mute setting and companion bond score are stored in browser local storage. This is a local-device preference, not yet synchronized across a user's signed-in devices. Do not store provider credentials or other secrets in this profile.
