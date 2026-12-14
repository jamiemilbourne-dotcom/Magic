# Magic Beyond

A dark-fantasy themed Android companion for managing a Magic: The Gathering collection and Commander decklists.

## Current starter features
- Home dashboard with collection and deck totals
- Search card names against the Scryfall API
- Add cards to a locally saved collection
- Track quantities and card printings
- Create Commander decklists and add cards
- Compare decklist quantities against owned collection quantities
- List missing cards
- Camera permission and live camera preview foundation

## Important current limitation
The camera screen currently opens a live preview. Automatic card recognition/OCR is not implemented yet. Use Scryfall search to add cards until that feature is added.

## Run
- Install dependencies with `npm install`
- Start with `npx expo start`

## Android APK
The `preview` EAS profile is configured to produce an installable APK:
`eas build --platform android --profile preview`

Before building, create/link the Expo EAS project and replace the placeholder project ID in app.json (or remove the extra.eas.projectId field and run `eas build:configure`).

Card data and images are provided by Scryfall. Magic: The Gathering is a trademark of Wizards of the Coast.
