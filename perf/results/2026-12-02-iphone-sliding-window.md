# iPhone: the sliding window, step 2 of fix A (2026-12-02)

Issue 24 part D, fix A. The same long scroll up as recording B in `2026-12-02-iphone-scroll-and-reveal.md`: the longest session, a normal speed, about 90 s, then back to the list. Same iPhone, same recording method (Time Profiler, Hitches, Activity Monitor, attached to OrbiTutor, over Wi-Fi).

## Step 1 was dropped (user decision)

`removeClippedSubviews` on the transcript ScrollView would stop most of the walk. But React Native 0.88.1 runs the clip step before the scroll anchor step after each mount (`RCTScrollViewComponentView mountingTransactionDidMount`). When older rows come in above, the anchor row moves out of the clip area and is removed, and `maintainVisibleContentPosition` stops ("superview != _contentView"). The content would jump at each step. A fix needs a React Native patch. The user chose not to keep a native patch and to go to step 2. `enableViewCulling` is not an option: it removes off-screen views completely, so each island WebView would load again on each scroll.

## Step 2, first version: 90 rows (build 45, commit `bac6803`)

The window keeps at most 90 rows (3 pages). Steps of 10 rows, two screens before the edge, at an idle moment. A separate step removes the rows on the far side. A step only adds or only removes rows, so the content height change of a step over the reader is the scroll shift of `maintainVisibleContentPosition`.

|                                   | Recording B (before) | Build 45       |
| --------------------------------- | -------------------- | -------------- |
| Hitches                           | 402                  | 217            |
| Hitches longer than 33 ms         | 7                    | 5              |
| Worst hitch time in 10 s          | 90 to 150 ms/s       | 65 to 75 ms/s  |
| Memory during the scroll          | 460 to 1122 MiB      | 338 to 962 MiB |
| Memory back on the list           | 611 MiB              | 374 MiB        |
| Main thread busy                  | 55 to 58%            | about 51%      |
| Clip walk from mount transactions | 35.4 s               | 24.0 s         |
| Clip walk from scroll events      | 5.9 s                | 4.3 s          |

New fact (both recordings, `split.py` in the notes folder `perf-tools-2026-12-02`): most of the walk comes from mount transactions, not from the scroll. React Native walks all views in the scroll content after each mount, for the scroll anchor. The cost of the walk is the number of mounted views times the number of walks.

Result: better, but not the expected result. Memory still grew, and the walk was still about 62% of the busy main thread.

## Diagnostic build (local branch `diag/24-d-window-log`, `789497c`, not for merge)

The build logged each window step and the content height (`2026-12-02-iphone-window-diag.json`). The recording started before its start line showed, so the trace holds only the first 45 s of the scroll (memory 202 to 625 MiB). Next time, record for 240 s.

- The window works as coded: 25 steps (16 add, 9 trim). At most 100 rows for a moment, then 90.
- **90 rows of this session are 66,000 to 74,000 pt of content, about 70 screens** (about 730 pt for each row). A text row is a whole teacher reply. A limit in rows does not limit the views.
- The React commit counter (a devtools hook in `diag-entry.js`) gave 0. No commit count.

## Next: limit the window by height (designed, not built)

- Keep about 5 screens of rows above and 5 screens below the reader. Trim a side when it is more than 7 screens (hysteresis), down to 5.
- Add steps of about 2 screens: the number of rows comes from the average known row height (1 to 10 rows; 3 when no height is known).
- Trims use exact row heights. Each reveal slot reports its height (`onLayout`, plus its top space when shown). A row's height is known only when all its slots have reported. A trim stops at the first row with no known height, so it never removes a row that the reader sees.
- Adds come before trims. No step before the open is settled (the reveal idle), because the open first shows the top for one frame.
- Expected: about 10 to 15 rows mounted instead of 90 in this session, so the walk falls about 6 times and stays flat. Memory should stop growing, because React Native reuses removed views. Not proven: the recording shows it.
