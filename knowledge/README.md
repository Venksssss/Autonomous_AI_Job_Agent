# Knowledge folder

Put your own Markdown files here: projects, achievements and past cover letters. Only `examples/` is tracked by git.

Each file starts with a front-matter block that sets its type and title:

```markdown
---
type: project        # project | achievement | cover_letter
title: My Project
---
```

Then run `npm run kb:ingest` (or use the dashboard's Reindex button). Only text you write here stays on your machine; just the chunks needed for each call are sent to Gemini.
