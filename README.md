# Year in routes

by [ELMEHDAOUI Ahmed](https://www.linkedin.com/in/ahmed-elmehdaoui-234182278/)

Turn a year of sport into a video. Load your Strava export, pick a design, and save an MP4 for your story or feed.

**[Open the app](https://year-in-routes.vercel.app)** · [Get your data](#get-your-data) · [Make a video](#make-a-video) · [Run it yourself](#run-it-yourself)

![The map film: a globe zooms into each city and draws its routes on the map](docs/media/map.webp)

Your files are read in your browser. They are never uploaded, and there is no account, Strava login or subscription.

> Everything shown here is invented. The athlete does not exist and nobody ran these routes.

![Both sections side by side: the map film, and the route designs](docs/media/both.webp)

## Two sections

### Map film

A globe flies to every place you were active and draws your runs, rides, walks and swims on real maps. A dial fills in day by day, last year's distance is the mark to beat, and one activity gets a highlight.

![The map film section with its controls](docs/media/ui-map.png)

### Routes

Three designs made only from the shapes of your routes, in light or dark.

| Globe | Flight | Pile |
|---|---|---|
| ![Twelve months of routes wrap onto a globe](docs/media/globe.webp) | ![The camera flies through routes hanging in space](docs/media/flight.webp) | ![All routes pile up on one spot](docs/media/pile.webp) |
| A calendar fills up, then wraps onto a globe | A flight through the year | Every route on one spot |

Full videos: [both sections](docs/media/both.mp4), [map film](docs/media/map.mp4), [globe](docs/media/globe.mp4), [flight](docs/media/flight.mp4), [pile](docs/media/pile.mp4)

## Get your data

Strava lets you download everything you have recorded, free of charge. You need the website, not the phone app.

1. Sign in at [strava.com](https://www.strava.com).
2. Hover over your profile picture at the top right and choose **Settings**.
3. Open **My Account**.
4. Under **Download your account**, press **Get Started**.
5. Find the download request step and press **Request download**.

   > **Careful:** the same page can also delete your account. Use only the download request.
6. Wait for Strava's email. It can take a few hours.
7. Open the link in the email and save the ZIP. Do not unzip it.

Strava's own instructions are in [How Do I Export My Strava Data?](https://support.strava.com/hc/en-us/articles/216918437-Exporting-your-Data-and-Bulk-Export)

No export yet? Try the app with [fake-strava-export.zip](examples/fake-strava-export.zip), or simply open it: it starts with a sample year.

## Make a video

1. [Open the app](https://year-in-routes.vercel.app) in Chrome or Edge on a computer.
2. Drop the ZIP on **Choose your Strava export**.
3. Choose **Routes** or **Map film**, then the year and the activity types to include.
4. Set the look: design, background, shape (3:4 for a feed, 9:16 for a story) and a length up to 60 seconds.
5. In the map film you can also pick the highlight, add your name and photo, and keep runs and rides apart.
6. Press **Save video**, or **Save image** for the moment on screen.

The page forgets your data when you close or reload it, so keep the ZIP.

## If something goes wrong

| What you see | What to do |
|---|---|
| Strava's download link shows an XML error such as `InvalidAccessKeyId` | The link no longer works. Request a new export and use the newest email. If it happens again, contact Strava support. |
| "No activities found in there" | Choose the ZIP from Strava's email itself, not a file from inside it. |
| Totals differ a little from Strava | The export's activity list follows your account language. If it is not in English, totals are worked out from the GPS files instead, and activities without one are left out. |
| An activity counts but has no line | It has no GPS, like a treadmill run or a gym session. |
| "Some maps could not be loaded" | Check your connection, then switch sections and back. |
| "This browser cannot make MP4 files" | Use a recent Chrome or Edge. |

You can also drop single GPX, TCX or FIT files on the page.

## Privacy

- Your export is opened by code running in your own browser. No activity, route or total is sent anywhere.
- The map film has to ask for map pictures. OpenFreeMap and the AWS terrain tiles can therefore see which areas you were in, but not your routes. The Routes section makes no such requests.
- The original files can contain the start and end points you hide on Strava. **The map film shows real streets, so check it for your home before you share it.**

## Run it yourself

You need [Node.js](https://nodejs.org) 22.12 or newer.

```sh
git clone https://github.com/ELMEHDAOUIAhmed/year-in-routes.git
cd year-in-routes
npm install
npm run dev
```

Then open http://localhost:5173.

| Command | What it does |
|---|---|
| `npm test` | Runs the tests |
| `npm run build` | Checks the types and builds the site into `dist` |

It is a static site, so any web host will do. On Vercel, import the repository and keep the default settings.

### How it is put together

- `src/data` reads the export: `activities.csv` plus GPX, TCX and FIT files.
- `src/recap` holds the three route designs. Each one paints the picture for any moment, so the preview and the saved video always match.
- `src/map` holds the map film. `plan.ts` groups activities into places, `tiles.ts` takes still pictures of the maps, `timeline.ts` moves the camera and `film.ts` draws each frame.
- `scripts` makes the invented sample data.

Never commit a real export. `.gitignore` blocks ZIP, GPX, TCX, FIT and CSV exports to help with that.

## Inspired by

The ideas behind both sections come from other people, and they deserve the credit.

- **Routes** is modelled on [Runimate](https://runimate.vercel.app) by [@runarchive.js](https://www.instagram.com/runarchive.js), a personal, non-profit project. Its yearly recap has more designs than this one and opens with a key that its maker shares on Instagram. If you like Globe, Flight or Pile, go and see the original.
- **Map film** is modelled on a year-in-sport film that Rosen Todorov shared on Instagram.

The code here was written from scratch, after watching their videos. If you are one of them and would like something changed, please [open an issue](https://github.com/ELMEHDAOUIAhmed/year-in-routes/issues).

## Credits

- Maps: [OpenFreeMap](https://openfreemap.org), [© OpenMapTiles](https://www.openmaptiles.org/), data from [OpenStreetMap](https://www.openstreetmap.org/copyright). The credit inside the map film must stay in the video.
- Terrain: [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/), with elevation data from USGS, NOAA and [others](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).
- Country shapes: [Natural Earth](https://www.naturalearthdata.com).
- Sample routes: made with the [FOSSGIS routing service](https://routing.openstreetmap.de) from OpenStreetMap data, available under the [ODbL](https://opendatacommons.org/licenses/odbl/).

## Author

Made by **ELMEHDAOUI Ahmed**. If you made a video with it, [thank me on LinkedIn](https://www.linkedin.com/in/ahmed-elmehdaoui-234182278/).

This project is not affiliated with or endorsed by Strava.
