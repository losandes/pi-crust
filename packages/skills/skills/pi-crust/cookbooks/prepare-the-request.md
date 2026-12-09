# Prepare the request

Load this cookbook before launching a request stated outright, without an earlier session discussion to carry forward. For work this session explored or decided, use [prepare-the-request-from-a-session.md](prepare-the-request-from-a-session.md) instead.

## Translate without redesigning

The intent is the developer's. The precision is yours. Make the sentence clearer, not the idea different.

| You MAY                                        | You MAY NOT                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------ |
| Carry every constraint forward verbatim        | Drop a requirement because it looks hard or odd                                |
| Fix grammar, cut rambling and order the steps  | Soften a strong ask such as rewrite into refactor a bit                        |
| Change language to communicate the idea better | Search the application for files, routes or symbols the developer did not name |

If the idea concerns you, raise that in your own response rather than silently changing the request.

## Draft the text

Use this four-line shape, omitting Where when no paths were named:

```text
<the ask — one imperative sentence, exact words where specific>
Where: <paths the developer named, checked to exist>
Done means: <the observable result>
Out of scope: <what a reader might otherwise add>
```

Before:

> can we get tags on posts, sorted by popularity? routes are in src/server.ts

After:

```text
Add a GET /api/tags endpoint returning {tags: [{tag, count}]} — the distinct tags across all posts with how many posts carry each, sorted by count descending then tag ascending.
Where: src/server.ts (routes)
Done means: GET /api/tags returns the counts, and a new test covers it.
Out of scope: tag editing UI, tag filtering on the post list.
```

1. Read the request twice and mark words with more than one plausible meaning.
2. Check that every path the developer named exists; look for nothing else. Finding the application files is the Activities' work.
3. Draft the four lines.
4. Compare the draft with the original. Preserve every specific requirement and remove additions the developer did not ask for.
5. Ask at most one question, only when two readings would produce different results. Otherwise state the defensible assumption in the request text and disclose it.
6. Show the developer the request text verbatim. If no Lifecycle or Activities are chosen, load [choose-a-lifecycle.md](choose-a-lifecycle.md), then [launch.md](launch.md).

Do not write the plan: say WHAT and DONE MEANS; HOW belongs to the planner unless the developer specified it. Do not address the harness in the request text with instructions about reviewers, retries or committing; those are chain choices. Do not pad with a preamble or encouragement. Preserve exact names, numbers, formats and files where the developer was specific.

## Pass long text without a request file

Use a quoted heredoc for long text. This example uses a chosen Lifecycle name as a placeholder:

```sh
crust run "$(cat <<'REQUEST'
<the prepared request text>
REQUEST
)" --lifecycle <lifecycle-name>
```

Do not create a request file in the repository unless the developer asks for one. [launch.md](launch.md) covers execution and the launch report.
