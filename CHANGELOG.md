# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [96.11.0] - 2027-01-02

### Added
- **Web: export for the places a video goes to.** Choose YouTube, Short, Reel, TikTok, Facebook, an Instagram post or a square, one or several. One press makes a file for each shape, such as 16:9 and 9:16 together. You see each size before you export: filled, on a blurred back, whole, or following the speaker. Any size can become a project of its own.
- **Web: MP4 with H.264 and AAC,** at 30 or 60 frames a second. It is the default now wherever the browser can make H.264. A browser that can't make AAC gets an encoder that comes with the editor.
- Web: what an app covers. The grid and the export show, in red, about where Reels, TikTok, Shorts and Facebook put their buttons and text. Titles and captions are kept clear of them in the exported file, and the project stays as it is.
- Web: standard loudness, -14 LUFS, for the whole mix of an export. The export tells you how loud it was before and after. You can switch it off.
- Web: an export says which file and which stage it is at, and about how long the rest takes.
- **Web: a publishing queue that waits for you.** Videos wait with their title and text until you approve each one. Then it is published now, at the next of your weekly times, or at a time you choose. YouTube and Facebook pages get it straight from your browser, with your own key. For Instagram and TikTok the file and the text are made ready, and you post them. Whatever changes after your approval has to be approved again.
- **Web: results.** How each published video did against your own usual, by counted numbers only, and what your better videos have in common. Where there are too few videos, it says so. Views are counted on YouTube with your key, or you type them in.
- Web, for agents: `clearOfButtons`, `places` and `fit` for `exportVideo`, and the tools `queuePost` and `posts`. An agent can put a video in the queue. It can't approve or publish.

### Changed
- Web: when a video gets another shape, titles and captions that are too wide for it get more lines.

## [96.10.0] - 2027-01-01

### Added
- **Web: a script and a teleprompter.** Write what you say, and read it from a screen of large letters that scrolls at your pace while the microphone records and the video plays along. Pause, change the pace, or turn the letters over for the glass of a real teleprompter. Hebrew and English paragraphs each go in their own direction.
- **Web: takes.** Every recording of the same place is kept. Hear them, choose the one that is used, or record another; the one you choose takes the place, loudness and fades of the last one.
- **Web: narration from text, in Hebrew and English.** Write a text and choose one of seven voices. It is read on your device, with a model that is downloaded once when you ask for it. Hebrew numbers get their gender, and dates, hours, prices and short forms are said the way people say them. Hebrew and English can stand in one sentence. Change the text and it is read again in the same place. Captions come from it without listening.
- **Web: your own voice.** Choose a recording of yourself, say that it is yours, and narrations get the color of your voice. It is learned and kept only on your device, in no project and no backup, until you delete it.
- Web: a cloud voice service can read instead, only if you choose it and give your own key. The dialog says that the text leaves the device and where it goes.
- Web, for agents: `setScript`, `addTake`, `useTake`, `deleteTake` and the tool `script`, `addNarration` and the tools `voices` and `narrate`. An agent never uses the cloud voice, never adds a voice and never downloads one.

### Fixed
- Web: captions from speech no longer miss the first sentence of a part. The model sometimes began with the second one, and now that start is listened to again.

## [96.9.0] - 2027-01-01

### Added
- **Web: edit on the picture.** Drag, resize and turn titles, shapes and pictures in picture right on the preview, or with the keyboard. Double-click a title to write in it where it stands.
- **Web: brand kits, one for each client.** A kit has the names, the logo and its corner, three colors, a typeface, the style of the captions and the end slide. One press gives it all to a video, and titles, captions, question cards and covers that you add later follow it. Change the kit and press again to update the video.
- **Web: ready templates** for YouTube, a Reel, a Short, TikTok, a podcast clip, a tutorial and a feed post: the shape of the picture, a title in its place, the place, size and style of the captions, and your brand. Start one from the home screen, or give one to the open video from the library.
- **Web: covers in five designs,** in the colors, letters and logo of your brand. The title is suggested from what is said, the picture is the sharpest one, and you can change all of it: drag the title on the cover, or use the sliders.
- **Web: follow the speaker.** A wide video becomes 9:16, 4:5 or 1:1 and the frame stays on whoever speaks: still while they are still, gliding when they move, and jumping where the camera was changed. You choose whom to follow and how close. It looks for faces on your device, and the movement is made of ordinary keyframes that you can change.
- Web: clips from a talk, and the automatic edit of a tall video, follow the speaker.
- **Web: the background without a green screen.** Blur what is behind a person, put a color or a picture there, or take it away from a picture in picture. A title can stand behind the speaker. The person is found on your device, once for each recording, and the preview and the exported video use the same outline. An export finds what was not found yet.
- Web: one choice in the format menu sets how all clips fit in the frame. The blurred back now fills the whole frame wherever you move, turn or shrink the picture, draws faster, and is the same in the preview and in an export of any size.
- Web: on the timeline, a logo or another picture in picture no longer hides the clips under it.
- Web: the end slide stays last when you add clips, and the logo stays for the whole video.
- Web: titles and shapes move too. They have keyframes like clips, and every movement between two keyframes has its own easing: even, soft, slow start, slow end, a little too far and back, or a jump.
- Web: blend modes and opacity for titles, shapes, small pictures and split screens.
- Web: 17 more sound effects, such as applause, rain, typing and a drum roll, sorted by kind.
- Web: speeds from 0.1x to 8x. Below 0.25x and above 4x a video is silent, in the preview and in the exported file.
- Web, for agents: `applyBrand` and the tool `brands`, `useTemplate`, covers with `setPost` and the tool `coverIdeas`, `followFace` and the tool `followSpeaker`, `setBackground` and the tool `cutOutPeople`, `setLayerPose`, `setLayerKeyframe` and `removeLayerKeyframe`.

### Changed
- Web: a new brand kit is empty. The sample name, phone and website never get into a video.

### Fixed
- Web: the editor no longer glides to a panel or a caption if your device is set to less motion. It goes there at once.
- Web: a cut in the middle of a soft movement no longer changes how it looks.

## [96.8.0] - 2027-01-01

### Added
- **Web: work with an AI agent.** NovaCut has an MCP server now, one file that runs on your computer. An agent that is connected edits in the editor that is open in your browser, and you see every step. It can read a summary, the transcript and pictures of the video, edit with the same operations as the buttons, and export. The editor connects only after you said yes, and only to your own computer. The README says how to connect it.
- Web: plans. Before a large edit an agent has to say in plain words what it wants to do. You approve all of it or a part, ask for another plan or say no. Without that the editor refuses, also when many small edits add up to a large one.
- Web: a review of everything that was done for you. Each change by an agent or an automatic tool is kept or taken back by itself, and so is each step of it, while your later edits stay.
- Web: standing rules for automatic edits, such as no music under what is said, never the same sound effect twice, and always Hebrew captions. Write more in your own words. They are under Settings, and an agent gets them.
- Web: notes on the picture. Draw around a place, write or say what should change, and send several notes together. An agent changes only what you marked, and answers each note.
- **Web: clips from a talk.** Parts of a long class or talk that stand on their own are found in its transcript, each with a title, its strongest sentence, its ending and the reasons. One press makes each a vertical project with captions, zooms, a cover and the text of a post. The talk itself stays as it was.
- Web: automatic edit. Choose files, choose fast or calm, and press: many clips become a story, a long talk becomes clips, and a short talk becomes one polished video. All of it can be changed by hand, and taken back step by step.
- Web: a question card for the beginning of a video. It says that the question is a viewer's, or asked in the talk, and never shows a name.
- Web: a cover and post text for each project: the sharpest pictures are suggested, with the title on them.
- Web: saved looks. Keep the colors, captions, titles, transition and music of a video you like, give them to another one, or make them your house style.
- Web, for agents: `keepRanges`, `styleClips`, `addQuestionCard`, `setPost` and `answerNote`, and the tools `findMoments`, `makeClip`, `styles` and `notes`.

### Changed
- Web: Magic Edit and the other automatic tools leave out what one of your rules forbids, and wait in the review.

### Fixed
- Web: the question mark of a Hebrew hint in an empty text field is at the end of the sentence.

## [96.7.0] - 2027-01-01

### Added
- **Web: edit by text.** What is said in a video is written out beside the picture. Mark words, like in a document, and cut them: the gap closes, and the captions and sounds follow. A cut goes through the quiet moment between words. It needs the transcript that *Captions from speech* makes, and works for a talk of two hours.
- Web: pauses are found and cut, with your choice of how quiet, how long and how much to leave. So are hesitations (um, אה, אממ) and words said twice. Every find is listed and shown in red on the timeline. You can hear how the video would sound without it, and only what is ticked is cut, as one step to undo.
- Web: clean voice. Noise and the hum of the mains go, quiet sentences come nearer to loud ones, and the loudness is set for the web, podcasts or television. You compare before and after by ear first. The recording itself never changes, and everything happens on your device.
- Web: zooms on what is said with force. They are suggested from the voice, listed, and can be watched before they are added. They never come in a steady rhythm, and each becomes ordinary keyframes.
- Web: cuts on the beat. The clips get a little longer or shorter so that every cut lands on a beat of the music, after a list of what changes. Clips in which someone speaks keep their length.
- Web: free photos and videos from Wikimedia Commons, over the talk or after it. Only files that may be changed and used for anything are shown, and the credits are kept in the project, ready to copy. Your search words go to that site when you press Search, and nothing else of your project does.
- Web, for agents: `cutWords`, `cutRanges`, `cleanVoice`, `cutOnBeats` and `creditFile`, and the finders `findPauses`, `findFillers`, `findZooms`, `measureVoice`, `findStock` and `getStock`.

### Changed
- Web: the beat of a song is found also where nothing hits on it, so *Mark the beats* gives an even row of markers.
- Web: a project with hundreds of pieces of video opens without waiting for all of them, and holds no more than 24 players at a time.

### Fixed
- Web: a cut inside speech or music no longer clicks in the exported video.

## [96.6.0] - 2027-01-01

### Added
- **Web: captions from speech, on your own device.** The editor listens to the recordings in a video, in Hebrew, English and 19 more languages, and writes each word at the moment it is said. The sound stays on the device. The speech model is downloaded once from huggingface.co, after you press a button that says how big it is (80 to 763 MB); it can also be loaded from files, works offline, and can be deleted. Hebrew uses a model by ivrit.ai. Listening goes on while you edit, and when it is stopped it goes on from there.
- Web: captions made from speech light up word by word when each word is said, and stay with what is said: when you cut, move, trim, split or speed up a recording, its captions follow.
- Web: a list of all captions beside the picture, for fixing mistakes: play one, correct it, split it at the cursor, join it with the next, delete it, and find and replace in all of them. A correction keeps the time of every other word, and the transcript learns it too. It stays quick for a talk of two hours.
- Web: a list of names and terms the way you spell them: people, places, Hebrew words in English text. The speech model gets it before it listens, and proofreading finds where a name sounds right but is written otherwise, in Hebrew and in English. You see every place first and choose what to correct. The list stays on your device and serves all your projects.
- Web: captions in two languages at once. A translation is smaller, right under its caption, and stays with it when you cut, move, join or split. Each language can be removed. Translating is done on the device, by the browser where it can and by a model of 640 MB otherwise, in 21 languages, with the names on your list kept as you spell them. It is a draft: the list of captions shows it next to the original, and tells you when the original changed since. A translation can also come from a subtitle file, and the SRT export makes a file for each language.
- Web: "Give all captions this style", in the panel of a caption.
- Web: captions from speech can also be made by a cloud service of your own choice, with your own key. It is never chosen by itself and never needed. The dialog says where the sound goes before anything is sent, and the key is kept on your device only if you ask for it.
- Web, for agents: the transcript of a video, word by word (`novacut.transcript()`), and operations to give one, to make captions of it and to split a caption.

### Fixed
- Web: in word-by-word captions with both Hebrew and English in a line, the words light up in the order they are read.
- Web: a Hebrew line that begins with an English name is read from the right in captions made from speech, and in the subtitle file.
- A subtitle file comes in whole. Everything after the first 1,000 captions was left out without a word, and so was what came after the first 300 letters of a caption. In the web app, entries whose times make no sense are listed after the import.

## [96.5.0] - 2027-01-01

### Added
- **Web: every edit is a named operation, and an agent can do the same edits as you.** 39 operations with checked arguments cover everything the editor's controls do. They run one at a time or several as one step, all or nothing, and an error says which one failed and why. A program in the page reaches them through `window.novacut`, which also gives a short summary of the project. An MCP server is not included yet.
- Web: a change history for each project, under *Settings*: what was done, when, and by whom (you, an agent or an automatic tool), in Hebrew or English. It stays on the device and is not part of a backup.
- Web, for agents: cutting a stretch of time out of every track at once, changing the order of the clips, a zoom in and out, and merging, replacing in and styling captions.

### Changed
- Web: a turn of a slider, a drag and a round of typing are one undo step each, and one that ends where it began leaves none.
- Web: several files that are added together are opened first and then added as one step. The progress is shown meanwhile.
- Web: giving a project another name can be undone.
- Web: the start of a recording that plays faster can be moved only as far as half a second of video is left.

### Fixed
- Web: names on the timeline that mix Hebrew with English or numbers are in the right order, and a long Hebrew name shows its beginning.
- The About text, the website and the web ZIP still said MIT. They say GPL-3.0 now, as the license does, and the ZIP includes NOTICE.

## [96.4.0] - 2026-12-27

NovaCut has a new design, and it is the same one in the browser, in NovaCut Web and in NovaCut Pro for Android. So are the tools: what one can do, the other can do too.

### Added
- Web: the format of a project is picked from a list with a drawing of each one. The button used to jump to the next format.
- Web: a slider that was moved shows a button that resets it. Double-clicking the slider still works.
- Web: projects show a picture of their first clip and their length, and a search that finds nothing says so.
- Web: *Settings* leads to the languages and lists the keys that step through the video.
- NovaCut Pro: a layout for tablets and wide screens, like the web editor on a computer.
- NovaCut Pro: export at 60 frames per second, save a frame as a picture, hide a row of the timeline, reset one slider at a time, and switch snapping off.
- **NovaCut Pro: the tools of the web editor.** Magic Edit in eight styles, with 15, 30 or 60 seconds, a track to listen to before you choose, and another take. The music library with 30 tracks and 12 effects. Keyframes with ready-made moves. 15 looks and 12 transitions, picked from pictures of your own clip. Hue, blur, vignette and grain. Three ways to fit a clip in the frame. Titles with outlines, shadows, a glow, a karaoke entrance and exits. Subtitle files as titles. Fades, music that gets quieter under speech, and markers on the beat. Two sample projects to begin with, a level meter, and the keys of the web editor on a keyboard.
- **Web: the tools of NovaCut Pro.** *Before and after* from two photos. Captions typed one line after another. Your logo, with an opening and an ending made from it. A mosaic that hides a face or a number. Five sets of colors that go over a look. The start of a clip inside its file. Silence cut from the ends of a sound. Sounds can be split. A list of earlier exports, and a share button. Several projects can be chosen and deleted together.
- **Projects open in both.** A backup file of the web editor opens in NovaCut Pro and the other way round, with its photos, videos and sounds.
- Web: *Duck under speech* also makes music quieter under a recorded voice-over.

### Changed
- **Web: a new layout.** On a computer the editor fills the window: the library on one side, the tools of the selected clip on the other, the video between them, and the timeline over the whole width below. On a phone the video stays in view while you change something further down, all playback and editing buttons fit on the screen, and dialogs come up from the bottom edge.
- Web: one orange button on each screen shows the next big step. Everything else is quieter, what is switched on is marked the same way everywhere, and text, shapes, music and sound effects each have their own color on the timeline.
- Web: text is never smaller than 12 pixels and has enough contrast in both themes.
- Web: everything but the timeline and the picture can be used with a keyboard and a screen reader. Dialogs keep the keyboard inside and give it back where it was, buttons say whether they are on, and a project card is a real button.
- **NovaCut Pro: the design of the web editor.** The colors, sizes, texts and icons now come from the web editor itself, and the projects, the editor, the timeline and the dialogs look and work the same. Tools are in a panel below the video instead of behind menus.
- NovaCut Pro: *Magic Edit* and *Before and after* start in the editor, under *Media*. The branding kit is under *Brand*, and a backup is restored with *Import* on the projects screen.
- Titles in videos use typefaces that come with the editor: Heebo, Frank Ruhl Libre, JetBrains Mono and Anton. Before, the *Serif* and *Poster* titles looked different on every device.
- NovaCut Pro: the filters, transitions, titles, backgrounds, music and effects are worked out as in the web editor, so a project looks and sounds the same in both. Projects made with earlier versions keep their clips where they were; colors, titles and music can differ slightly.
- The website has the same design and shows the web editor and the new Android screens.
- All the pictures and animations in the README are newer captures. The dialogs and the music library show the new design; those with the Live Globe project still show the one before it.

### Fixed
- Web: a title that mixes Hebrew and English could have its words in another order in the exported video than in the preview.
- Web: with the light theme, the page was dark for a moment while it opened.
- Web: the first photo or video of a new project is shown right away, also when the playhead was further on than its end.
- NovaCut Pro: *Magic Edit* keeps a song of yours that is muted. A backup can be saved while you go on editing.
- Web: on a screen of about 1024 pixels, the button that saves a frame could be hidden behind the panel beside it. On phones narrower than 350 pixels, the last playback button was cut off.
- Web: in Hebrew, the names of the formats stood away from their drawings.
- Web: the pictures on the two flip buttons were the wrong way round.
- Web: the hint about dragging layers covered the bottom of the video all the time. It now shows only while the pointer is over the picture.

## [96.3.2] - 2026-12-27

### Fixed
- Web: opening the audio shelf on a computer made the tools panel wider and pushed the rest of the editor off the screen.
- Web: the thumbnails of the looks could be black for a video clip that was not under the playhead, and drawing them moved the video that the preview plays, which could hold up the start of playback.

### Changed
- The screenshots in the README show the editor as it looks now, with Magic Edit and the music library.

## [96.3.1] - 2026-12-27

### Added
- **NovaCut Web for Android: voice-over recording.** The app now asks for the microphone the first time you press *Record a voice-over*. The recording stays on the phone, as everything else does.

## [96.3.0] - 2026-12-26

A large step for the web editor, in the browser and in its Android app (NovaCut Web). NovaCut Pro, the native Android app, is not changed apart from its version number.

### Added
- **Web: Magic Edit.** Pick one of eight styles (Energetic, Cinematic, Calm, Memories, Travel, Party, Urban, Retro) and the editor makes the first cut. It looks at every recording to find the parts where the most happens, takes several parts of long recordings, cuts on the beat of the style's track with a rhythm that changes from clip to clip, and adds movement, transitions, a look, music, a sound on the cuts and a title. You can ask for 15, 30 or 60 seconds, listen to a style's track before choosing, and ask for another take of the same style. One Undo brings the project back.
- **Web: a music library.** 30 tracks in seven kinds (chill, pop, hip-hop, electronic, Latin and world, cinematic, acoustic) and 12 sound effects, with listening before adding. The editor's own synthesizer makes all of them in your browser, so no recording by an artist is involved, nothing is downloaded, and they are free to use in any video. They replace the three simple tunes of earlier versions, which old projects still play.
- **Web: keyframes.** Position, zoom, rotation and opacity of a clip can change over time, with ready-made moves (zoom in, zoom out, pans, fade in) and linear or smooth easing. They follow splits and speed changes.
- **Web: 15 looks and 12 transitions**, picked from live thumbnails of your own clip. New looks: Cinema, Golden hour, Fade, Noir, Neon, Dream. New transitions: slide up, push, spin, iris, dip to black, flash.
- **Web: more color tools:** hue, blur, vignette and film grain, and three ways to fit a clip in the frame (fill, fit, or fit with a blurred background).
- **Web: titles** with several lines, four typefaces, an outline, a shadow or a glow, nine entrances with a word-by-word karaoke one, and exits.
- **Web: subtitles.** Import an SRT or WebVTT file as titles on the timeline, and export the titles as an SRT file.
- **Web: sound tools:** fade in and fade out, lowering the music while a video speaks, markers on the beats of a song, and voice-over recording from the microphone (in a browser; the NovaCut Web app for Android asks for no microphone permission, so it has no recording).
- **Web: more ways out:** 60 frames a second, and the soundtrack alone as a WAV file.
- Web: the timeline shows real frames of every clip, the fades of sounds and the keyframes.
- Web: 24 stickers instead of 12, and title presets for subtitles, karaoke and neon.
- The landing page has a button that leads to the Android apps (APK) of the latest release.

### Changed
- **Web: a new look for the tools.** Sliders that show their value, rows of choices, color swatches, picture tiles for looks and transitions, and softer dialogs. The colors stay black, white and orange.

## [96.2.3] - 2026-12-23

No new features: playing, cutting and exporting work better.

### Fixed
- **Android: parts of an exported video could be black or cut diagonally.** It happened when the phone cleaned up its memory in the middle of an export.
- **Android: videos played faster or slower had no sound**, in the preview and in the export. They now keep it, at its own pitch.
- Android: the preview went dark for a moment at a cut to another video, and the outgoing clip jumped back when a transition started.
- Android: trimming a sped-up or reversed video cut the wrong part of the file, and could run past its end. Changing the speed in a clip's settings now changes its length, as it already did in the speed panel.
- Android: "trim silence" ignored a trim made before it.
- Android: changing the green screen while paused didn't change the picture.
- Android: a project that could not be saved, for example on a full phone, was lost silently. The app now says so.
- **Web: two open tabs overwrote each other's projects.** What is saved in one tab now shows up in the other.
- Web: green screen clips were blurry in exports.

### Changed
- **Android: a smoother preview.** It shows up to 30 pictures a second instead of 10, prepared ahead of the playhead.
- **Android: sound right after an edit.** It is mixed while it plays, so it no longer goes silent until the whole soundtrack is made again, and long projects need much less memory. Exports mix it while the video is drawn.
- Android: the picture follows the sound that is heard, also with wireless headphones.
- Android: projects are saved in the background, and at most four videos are kept open, so editing stays smooth in projects with many clips.
- **Web: a sharp preview.** It is drawn with all the pixels of the screen, and fills its place. While playing it takes fewer on devices that can't keep up.
- Web and Android: during a transition the outgoing clip keeps moving instead of freezing on its last picture.

## [96.2.2] - 2026-12-23

### Fixed
- Android: deleting a project now deletes the photos, videos and sounds that only it used. Files left behind by projects deleted earlier are cleaned up when the app starts.
- Android: colors of HD videos were slightly off in exports.
- Android: exporting a reversed video no longer starts with a picture from the wrong end when it uses the whole file.

### Changed
- **Web: faster exports.** Videos are made frame by frame instead of being recorded while they play, so an export no longer has to take as long as the video, no frame is skipped, and it continues when you switch tabs. Browsers that can't do this still record.
- Android: video frames are prepared on all processor cores, and reversed videos are read in larger steps, so exports with video take less time.
- Development: security updates for the Android build tools; Node.js 20.19 or newer is needed.

## [96.2.1] - 2026-12-23

A maintenance release: lost media, wrong cuts and slow exports are fixed, and the web editor now looks like the Android app.

### Fixed
- **Web: your media is safe.** Undoing a delete brought the clip back without its video, photo or sound. Files are now kept until nothing can need them, and the browser is asked not to clear them.
- **Web: backups include your media.** A backup held only the project, so it opened empty in another browser. Projects with media are now saved as one `.novacut` file; old `.novacut.json` backups still open.
- **Web: cuts continue where they should.** The second half of a split video, and a video trimmed from its start, used to play from the beginning of the file. Trimming can no longer go past the end of the file.
- Web: changing a video's speed now changes how long it lasts.
- Web: fades had no effect, and the outgoing clip jumped back during a transition.
- Web: an export can be cancelled, waits for all media to load, and pauses instead of freezing when its tab is hidden.
- Web: long projects were cut off on the timeline, which was also blurry and could not be scrolled by touch.
- Web: returning visitors could get the new page with old styles. Updates are now complete or not at all.
- Web: the level meter shows the real sound instead of a random animation.
- Web: a project file made by someone else could run code in the editor or replace one of your projects.
- Web: typing a title can be undone; browser recordings import at their real length; the whole editor is translated and opens in the browser's language.
- Android: removing a sound deleted its file, so undo, or another part of the same sound, stayed silent.
- Website: the page was wider than a phone's screen.

### Changed
- **Android: faster exports.** Exporting no longer has to take as long as the video; it runs as fast as the phone can draw.
- **Web: a new look** in NovaCut's black, white and orange, with one icon family instead of emojis.
- **Web on phones:** the video, playback and timeline are on the first screen, tools are in a bar at the bottom, and every button is large enough to tap.
- Android: targets Android 16, and the remaining English texts are translated.
- Website: new screenshots, opens in the visitor's language, loads far less, and no longer uses Google Fonts.

## [96.2.0] - 2026-12-22

A major upgrade of **NovaCut Pro for Android**.

### Added
- **Magic Edit:** pick photos and videos and get a finished video, with cuts, transitions, a color look, music and an optional title. Four styles: Energetic, Cinematic, Calm and Memories.
- **Fit, Fill or Blur:** choose what happens when a clip doesn't match the frame. Blur puts a soft copy of the picture behind it instead of black bars.
- **Text styles and fonts:** Classic, Box, Neon and Highlight styles, four fonts and more colors. Plain text gets a soft shadow so it stays readable.
- **One-screen export:** format, quality and expected file size together, and an export can now be cancelled.
- Rename a project by tapping its name in the editor.

### Changed
- **A new design.** Black, white and NovaCut's orange, one icon family, and the Rubik typeface for Latin and Hebrew. Nothing covers the video any more.
- **A new timeline.** The playhead stays in the middle and your project slides under it, with momentum. Clips show real frames, sound shows its waveform, a button on every cut sets the transition, and touch-and-hold moves things around.
- **Filters and styles are previewed on your own picture.**
- A gallery of projects with real covers, and Magic Edit styles right on the home screen.
- Changing a video clip's speed now changes how long it lasts.
- Hebrew is now laid out right to left everywhere, with the timeline and player kept left to right. Many texts that were always in English are translated into all five languages.
- The app starts in the phone's language.
- Back closes the open tool, then the selection, and only then the editor.
- NovaCut Pro no longer asks for any photo, video or audio library permission; it uses Android's file picker.
- The simulated sound meter, developer tools and the split-screen option (which never worked) are gone from the interface.

### Fixed
- "1080p" exports of vertical videos were about 608x1080. They are now 1080x1920, and 4K falls back to the largest size the phone can encode.
- On phones that render slowly, exported videos came out longer than the project and out of sync with the sound.
- Choosing an export format changed the project itself.
- New music, voice and sound effects were silent in the preview until something else changed.
- Large imports froze the app; they now run in the background.
- Audio-only and subtitle exports failed on Android 8 and 9.
- A crash while saving could make a project disappear.
- "My Branding" did nothing, "Orange" text was purple, and the tool sliders were too narrow to use.
- Rotating the phone during an export could crash the app, and the editor leaked video decoders and memory.

## [96.1.1] - 2026-12-21

### Changed
- Both Android APKs are now signed with the NovaCut release key, so future versions install as updates over this one. If you installed the 96.1.0 APKs, which used a temporary key, export your projects, uninstall, and install this version once.
- The release notes list the APK signing certificate fingerprint, so you can verify a download.
- Tailwind CSS 3.4.19, and `actions/checkout` and `actions/setup-node` v7 in CI.

### Fixed
- The emulator smoke test waits for Android to finish booting and retries when the emulator itself fails to start a process. App crashes still fail the build.

## [96.1.0] - 2026-12-21

Android apps are here: every release now includes two APKs.

### Added
- **NovaCut Pro for Android** (`NovaCut-Pro-v96.1.0.apk`): the native Android editor (Java, package `com.novacut.mobile`), now open source in `android-native/`. It imports real videos, photos and music from your phone, records voice-overs and exports with Android's hardware video encoder. It needs no internet permission.
- **NovaCut Web for Android** (`NovaCut-Web-v96.1.0.apk`): the web editor packaged as an Android app with Capacitor (`android-web/`). Exports, snapshots and backups open the Android share sheet so you can save them to Files, Drive or Gallery. The Back button closes dialogs and returns to the projects list.
- Web app: **Import** button on the projects dashboard restores `.novacut.json` backups.
- CI builds both APKs on every change and launches them on an Android emulator to catch crashes.

### Changed
- The downloadable web app is now named `NovaCut-Web-<version>.zip`, and one `NovaCut-<version>.sha256` file lists the checksums of every download.
- Release builds are signed with the project's release key when the signing secrets are configured.
- NovaCut Pro for Android no longer requests camera permission, which it never used.

### Fixed
- The native app's v96 source did not compile: the demo-project constructor, the RTL back-arrow helper and the "Apply filter to all clips" button (which had been placed in the text-color panel) are fixed.
- The native project depended on a Maven folder on the original author's computer; it now builds anywhere with the standard Google and Maven Central repositories and the Gradle wrapper.

## [96.0.0] - 2026-12-21

First open-source release.

### Added
- NovaCut Pro v96 Ultra web editor under `app/`, released under the MIT License.
- Install as an app (PWA) with offline support through a service worker and web app manifest.
- Self-hosted fonts (Inter, Heebo, JetBrains Mono) and a precompiled Tailwind stylesheet, so the editor makes no third-party requests.
- GitHub Actions: CI (build check, Playwright smoke tests on desktop and mobile) and a release workflow that attaches a ready-to-run zip to each GitHub release.
- Contributor docs: README, CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, issue and pull request templates.

### Changed
- Video export now renders a clean recording (no grid, selection box, guides or A/B curtain) of the **whole** timeline in real time, at the chosen 720p / 1080p / 4K resolution, with the soundtrack. It used to record about 2 seconds of the small preview.
- PNG snapshots are saved at full resolution without editor overlays.
- The "System Diagnostics" panel, which always showed "PASS 100%", is replaced by real browser capability checks and an About section.
- Upload accepts images only (video files were accepted but never shown).
- Landing page: the "Get it on Google Play" buttons now open the web app as "Try now", and the footer states the MIT License with a link to the source code.

### Fixed
- Undo after switching projects replaced the open project with a copy of another one.
- Edits from the media/text/sticker shelf after an undo or redo were silently lost.
- Uploaded images disappeared after a reload; they are now saved with the project (downscaled), and missing media shows a clear placeholder.
- Project names and brand-kit text could inject HTML into the page (XSS).
- Corrupt saved data could crash the app on startup.
- The brand kit was never saved.
- Download file names broke on characters such as `:` and non-Latin letters.
- On phones, the header overflowed and the Projects (back) button could not be tapped.
- During playback the inspector was rebuilt every frame, so its sliders and text field could not be used.
- Keyboard shortcuts fired while a dialog was open, Ctrl+S split a clip, and Escape did not close dialogs.
- Sliders, colors, animations, shape changes, markers, aspect-ratio changes, canvas drags and uploads can now be undone; plain clicks on the timeline no longer add undo steps.
- The bottom dock was always in Hebrew; it now follows the selected language.
- Pinch-zoom is no longer blocked, and touch drags on the preview and timeline are no longer cancelled by page scrolling.
- Deleting a project now asks for confirmation; storage-full errors are reported instead of silently losing changes.
- Accessibility: labels for icon-only buttons, dialog semantics, focus handling and visible focus outlines.

[Unreleased]: https://github.com/office212/novacut/compare/v96.11.0...HEAD
[96.11.0]: https://github.com/office212/novacut/compare/v96.10.0...v96.11.0
[96.10.0]: https://github.com/office212/novacut/compare/v96.9.0...v96.10.0
[96.9.0]: https://github.com/office212/novacut/compare/v96.8.0...v96.9.0
[96.8.0]: https://github.com/office212/novacut/compare/v96.7.0...v96.8.0
[96.7.0]: https://github.com/office212/novacut/compare/v96.6.0...v96.7.0
[96.6.0]: https://github.com/office212/novacut/compare/v96.5.0...v96.6.0
[96.5.0]: https://github.com/office212/novacut/compare/v96.4.0...v96.5.0
[96.4.0]: https://github.com/office212/novacut/compare/v96.3.2...v96.4.0
[96.3.2]: https://github.com/office212/novacut/compare/v96.3.1...v96.3.2
[96.3.1]: https://github.com/office212/novacut/compare/v96.3.0...v96.3.1
[96.3.0]: https://github.com/office212/novacut/compare/v96.2.3...v96.3.0
[96.2.3]: https://github.com/office212/novacut/compare/v96.2.2...v96.2.3
[96.2.2]: https://github.com/office212/novacut/compare/v96.2.1...v96.2.2
[96.2.1]: https://github.com/office212/novacut/compare/v96.2.0...v96.2.1
[96.2.0]: https://github.com/office212/novacut/compare/v96.1.1...v96.2.0
[96.1.1]: https://github.com/office212/novacut/compare/v96.1.0...v96.1.1
[96.1.0]: https://github.com/office212/novacut/compare/v96.0.0...v96.1.0
[96.0.0]: https://github.com/office212/novacut/releases/tag/v96.0.0
