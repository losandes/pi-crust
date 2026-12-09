# Choose a Lifecycle

Load this cookbook when the developer asks what can run here or which Lifecycle or Activities fit a request. Read `crust help <command>` for syntax before composing any of these commands.

## Read what this repository offers

Read the live catalogue, not names remembered from another repository.

Runs here — read the structured catalogue:

```sh
crust list --json
```

In your terminal — display the same catalogue for a person:

```sh
crust list
```

Exit status `1` means no catalogue was produced. Report the diagnostic and present nothing as the catalogue. An invalid-usage exit `2` also produces no catalogue. Use only a supported-schema response.

Present Lifecycles with their descriptions and Stages in order, including each Stage's strategy. Present planners separately. Present Activities whose `hidden` value is false; include hidden ones only when asked. Keep terminal Activities separate and never offer them to run on their own.

## Match the request

If the developer named a Lifecycle or Activities, use them. If another fits better, explain that in your own response and still use theirs.

When none is named, match this shape against descriptions and Stages in the live response, never against names from memory:

| Shape of the work                                                                       | Look for a chain that                          |
| --------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Changes code and the shape is not obvious, including new behavior or more than one file | Plans, builds, verifies and reviews end to end |
| Changes code in one well-understood edit                                                | Plans, builds and verifies                     |
| Implements a plan already produced in this session under a run identifier               | Starts at build and verifies                   |
| Confirms built work is what was asked for                                               | Ends in a judging Activity                     |
| Answers a question without changing anything                                            | Uses a single read-only Activity               |

A single Activity is for a question or a one-off, not for delivering unchecked work. The more complex the request, the more complete the chain: multiple files, a data or public-interface change, or uncertainty favors the more complete chain when two fit.

## Other ways to choose

When the developer's request calls for an agent's recommendation, `crust triage '<request>'` starts a run of its planner. That planner recommends a chain and does not execute the recommended chain. It starts an agent, so it is a launch under [SKILL.md](../SKILL.md), not a read-only way to inspect the catalogue. Use the listing above for catalogue questions.

When the developer wants the system to choose a chain and execute it, `crust operator '<request>'` does both; it is a launch too. Prepare the request text before either planner launch.

For building a command by answering questions, `crust please` is interactive. Hand it to the developer's terminal as [SKILL.md](../SKILL.md) requires when the host cannot supply that interaction.

One Activity, an ordered chain, and Activities at once are available without defining a Lifecycle; [launch.md](launch.md) gives examples. If nothing in the catalogue fits, say so and offer [configure.md](configure.md) for defining a Lifecycle rather than selecting a chain that omits necessary work.
