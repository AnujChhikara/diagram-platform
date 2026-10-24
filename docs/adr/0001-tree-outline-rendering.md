# Tree diagrams use a compact outline renderer

Tree diagrams render in stable source-order depth-first rows, with content-sized wrapped labels, depth tones, and parent connectors in a dedicated gutter. This replaces the wide ELK hierarchy only for `tree`; WBS and orgchart continue through the existing hierarchy renderer unchanged.

The diagram language and semantic model do not change: nodes, IDs, labels, styles, and parent relationships remain present. Rows grow to fit wrapped text, and connector geometry stays outside text bounds. Each depth has its own connector track inside a gutter sized from the tree's deepest level, so deep routes never merge into shallower trunks; only siblings sharing a parent share a vertical segment. `RENDERER_VERSION` is `2` because same-source SVG output changes; versioned cache identity behavior is otherwise unchanged. Corpus SVG baselines remain pending visual review of the after captures.
