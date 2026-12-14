module.exports = {
  plugins: [
    "@semantic-release/commit-analyzer",
    "@semantic-release/release-notes-generator",
    ["@semantic-release/changelog", {
      "changelogFile": "release-notes.md",
    }],
    "@semantic-release/npm",
    ["@semantic-release/github", {
      "assets": [
        { "path": "release-notes.md", "label": "Release notes" },
        { "path": "release-manifest.json", "label": "Release manifest (SHA-384 of every served file)" },
        {
          "path": "src/index.js",
          "label": "RUM Enhancer JS"
        },
        {
          "path": "src/index.md5",
          "label": "RUM Enhancer Hash"
        },
        {
          "path": "src/index.sri",
          "label": "RUM Enhancer SRI Hash"
        }
      ]
    }],
    ["@semantic-release/exec", {
      "verifyReleaseCmd": "./tagger.sh ${nextRelease.version} --check",
      "publishCmd": "./tagger.sh ${nextRelease.version} --manifest release-manifest.json package.json package-lock.json release-notes.md --exact --push"
    }],
    // After tagger.sh pushed the exact branch: full AEM Code Sync of it, and fail unless aem.live
    // serves the published manifest and files. Only then tagger.sh --promote moves the aliases,
    // which are synced and checked the same way (docs/RELEASE-MANIFEST.md).
    // verifyConditions checks AEM_ADMIN_API_KEY before anything is published.
    ["@semantic-release/exec", {
      "verifyConditionsCmd": "node release-sync.mjs check",
      "publishCmd": "node release-sync.mjs release ${nextRelease.version}"
    }],
    ["semantic-release-slack-bot", {
      notifyOnSuccess: true,
      notifyOnFail: true,
      markdownReleaseNotes: true,
      slackChannel: "optel-explorers",
    }],
  ],
  branches: ['main'],
};
