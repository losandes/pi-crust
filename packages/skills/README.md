# pi-crust skills

The portable pi-crust skill guides you through the `crust` command line by intent. In Pi, the addon also supplies the `/crust` command.

## Requirements

The addon does not install `crust`. It supports `crust` versions `>=0.2.0 <1.0.0`; the command line requires Node 22.19.0 or later. Install the command line separately:

```sh
npm install -g @polyn/pi-crust
```

## Pi

Install the addon into Pi:

```sh
pi install npm:@polyn/pi-crust-skills
```

Start a new session and use `/crust <request>` or `/skill:pi-crust` to begin.

## Claude Code

Add the marketplace and install its plugin:

```sh
claude plugin marketplace add losandes/pi-crust
claude plugin install pi-crust@polyn
```

Use `/pi-crust:pi-crust <request>` in a new session. The plugin is served from the repository and updates independently of npm.

## Other hosts that read skills

From your project root, unpack the addon and copy its portable skill into the shared skills directory:

```sh
npm pack @polyn/pi-crust-skills
tar -xzf polyn-pi-crust-skills-*.tgz
mkdir -p .agents/skills
cp -R package/skills/pi-crust .agents/skills/pi-crust
rm -r package polyn-pi-crust-skills-*.tgz
```

Start a new session in a host that reads `.agents/skills/`. It should list one skill named `pi-crust`; no adapter is required.

## Licence

[MIT](LICENSE).
