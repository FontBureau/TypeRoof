import markdownIt from "markdown-it";
import syntaxHighlight from "@11ty/eleventy-plugin-syntaxhighlight";
import path from 'path'
import fs from 'fs';
import eleventyNavigationPlugin from "@11ty/eleventy-navigation";
import { EleventyHtmlBasePlugin } from "@11ty/eleventy";
import embedEverything from "eleventy-plugin-embed-everything";
import markdownItGitHubHeadings from "markdown-it-github-headings";
import { getBasePath } from './base-path.mjs';

function* walkDirSync(relDirPath, basePath) {
    const fullPath = path.join(basePath, relDirPath)
      , stats = fs.statSync(fullPath)
      ;
    if (!stats.isDirectory())
        return;
    yield relDirPath;
    const files = fs.readdirSync(fullPath);
    for(const file of files) {
        const relFilePath = path.join(relDirPath, file);
        yield *walkDirSync(relFilePath, basePath);
    }
}

const pathPrefix = getBasePath()
    , pathPrefixWithoutTrailingSlash = pathPrefix.slice(0, -1);
export default function (eleventyConfig) {
    // Output directory: _site

    eleventyConfig.setIncludesDirectory("docs/_includes");
    eleventyConfig.addPlugin(eleventyNavigationPlugin);
    eleventyConfig.addPlugin(EleventyHtmlBasePlugin);
    eleventyConfig.addPlugin(embedEverything);

    // use this as the default layout.
    eleventyConfig.addGlobalData("layout", "typeroof");

    // Don't change
    eleventyConfig.addPassthroughCopy("index.html");
    eleventyConfig.addPassthroughCopy({"docs/favicon.ico": "favicon.ico"});
    // These are also mentioned in .eleventyignore
    eleventyConfig.addPassthroughCopy("lib");
    eleventyConfig.addPassthroughCopy("docs/experiments");
    // These are not ignored .eleventyignore
    eleventyConfig.addPassthroughCopy("docs/states-library/**/*.json");

    // Include Vite build output (built shell.html and optimized assets)
    eleventyConfig.addPassthroughCopy({ "dist/shell.html": "shell.html" });
    eleventyConfig.addPassthroughCopy({ "dist/legacy.html": "legacy.html" });
    eleventyConfig.addPassthroughCopy({ "dist/app/": "app/" });
    eleventyConfig.addPassthroughCopy({ "dist/assets": "assets" });

    let mdOptions = {
        html: true,
        // breaks: true,
        linkify: true,
        typographer: true,
    };
    const md = markdownIt(mdOptions);
    md.use(markdownItGitHubHeadings, {
        // NOTE: I support the cause of adding prefixes to heading ids,
        // as described in the docs of markdown-it-github-headings, but
        // the hrefs created here do not contain the prefixes. The suggestion
        // is to handle this by listening to hash changes and intercept
        // these, I'm not interested in that approach, I could live with
        // links to e.g. #section-introduction but I also think the risk
        // is in this case not really high, so I just don't use prefixes.
          prefixHeadingIds: false
        //, prefix: 'section-'
        , linkIcon: '#'
        , className: 'heading_anchor'
    })
    eleventyConfig.setLibrary("md", md);

    eleventyConfig.addPlugin(syntaxHighlight);
    eleventyConfig.addGlobalData('eleventyComputed.rootPath', ()=>{
        return data=>data.page.url
                .split('/')
                .filter(x=>x)
                .map(()=>'../')
                .join('');
        }
    );

    // Single source of truth for the "created with an agent" banner:
    // expose the hyphenated `agent-created` front-matter key under a
    // Nunjucks-friendly name so the layout can inject the note.
    eleventyConfig.addGlobalData('eleventyComputed.agentCreated', ()=>{
        return data=>Boolean(data['agent-created']);
        }
    );

    // The sidebar renders the whole navigation tree. Some branches (esp.
    // "Planning") contain many documents that would clutter every page.
    // Collapse the children of a given branch unless the current page IS
    // that branch or lives within its subtree. The full set stays reachable
    // from the branch's own index page (see docs/development/planning.md).
    eleventyConfig.addFilter('collapseNavBranch', function(pages, activeKey, branchKey='Planning') {
        const collectKeys = (node, acc)=>{
            acc.add(node.key);
            for(const child of node.children || [])
                collectKeys(child, acc);
            return acc;
        };
        const prune = (node)=>{
            const copy = Object.assign({}, node);
            if(node.key === branchKey) {
                const withinBranch = activeKey != null
                    && collectKeys(node, new Set()).has(activeKey);
                copy.children = withinBranch
                    ? (node.children || []).map(prune)
                    : [];
                return copy;
            }
            if(node.children)
                copy.children = node.children.map(prune);
            return copy;
        };
        return pages.map(prune);
    });

    // Nunjucks has no object spread; `a | merge(b, c)` stands in for
    // `{...a, ...b, ...c}` and returns a new object, later keys win.
    eleventyConfig.addFilter('merge', (...objects)=>Object.assign({}, ...objects));

    // Group pages under `basePrefix` by their first-level sub-directory.
    // `excludePrefixes` may be a string, an array of strings, or null.
    // Returns `{ root: Entry[], dirs: { name: string, items: Entry[] }[] }`,
    // where each Entry has `{ url, title, subPath, order, hasNav }`. Deeper
    // paths beyond the first-level sub-directory are kept in `subPath` (with
    // trailing slash, or empty string for direct children).
    eleventyConfig.addFilter('groupPagesBySubdir', function(pages, basePrefix, excludePrefixes=null) {
        const excludes = Array.isArray(excludePrefixes)
            ? excludePrefixes.filter(Boolean)
            : (excludePrefixes ? [excludePrefixes] : [])
          , root = []
          , dirMap = new Map()
          ;
        for(const item of pages || []) {
            const url = item?.page?.url;
            if(!url || !url.startsWith(basePrefix))
                continue;
            if(excludes.some(prefix=>url.startsWith(prefix)))
                continue;
            const rel = url.slice(basePrefix.length).replace(/^\/+|\/+$/g, '');
            if(!rel)
                continue;
            const segments = rel.split('/')
              , dirSegments = segments.slice(0, -1)
              , data = item.data || {}
              , nav = data.eleventyNavigation || {}
              , title = nav.title || data.title || data.topic || item.page.fileSlug
              , order = typeof nav.order === 'number' ? nav.order : Infinity
              , entry = {
                    url,
                    title,
                    subPath: dirSegments.length > 1
                        ? `${dirSegments.slice(1).join('/')}/`
                        : '',
                    order,
                    hasNav: Boolean(data.eleventyNavigation),
                }
              ;
            if(dirSegments.length === 0) {
                root.push(entry);
            }
            else {
                const topDir = `${dirSegments[0]}/`;
                if(!dirMap.has(topDir))
                    dirMap.set(topDir, []);
                dirMap.get(topDir).push(entry);
            }
        }
        const sortEntries = (a, b)=>
            a.subPath.localeCompare(b.subPath)
            || (a.order - b.order)
            || a.title.localeCompare(b.title);
        root.sort(sortEntries);
        const dirs = Array.from(dirMap.entries())
            .sort(([a], [b])=>a.localeCompare(b))
            .map(([name, items])=>({
                name,
                items: items.slice().sort(sortEntries),
            }));
        return { root, dirs };
    });

    // This creates directory listings for docs/states-library
    const libDir = 'docs/states-library'
   , directoryTemplate = `# States Library{% if page.url != "/${libDir}/" %}: {{page.url | remove: "/${libDir}" | remove_last: "/" }}{% endif %}

The **States Library** is a directory of states-data that one can load into [TypeRoof Shell](/shell)
for different purposes like demos, tutorials, examples, and testing.

If you don't know what to do with the files provided here, go to the [TypeRoof User Kit](/docs/usage)
and learn how to load states into [TypeRoof Shell](/shell).

## Directory Listing

{% if page.url != "/${libDir}/" %}
  * [\`../\`]({{ '../' | url}})
{% endif %}
{%- for item in statesList %}
    {% assign name = item[0] %}
    {% assign URL = item[1] | url %}
    {% assign isDir = item[2] %}


  * {% if isDir %}[{{ name }}/]({{ URL }}){% else %}{{ name }}
        <a href="/app/player#[autoplay]from-url:${pathPrefixWithoutTrailingSlash}{{page.url}}{{item[1]}}"
            target="_blank"
            title="open in player"
            class="state_button state_button-view"
            ><span class="material-symbols-outlined">play_circle</span>view</a>
        <a href="/shell#from-url:${pathPrefixWithoutTrailingSlash}{{page.url}}{{item[1]}}"
            target="_blank"
            title="open in shell-editor"
            class="state_button state_button-edit"
            ><span class="material-symbols-outlined">edit_square</span>edit</a>
        <a href="{{URL}}"
            target="_blank"
            title="download JSON"
            class="state_button state_button-download"
            ><span class="material-symbols-outlined">download</span>download</a>
        {% endif %}
{% endfor -%}
`
      , directoryTemplateFileName = 'index.md'
      , directoryTitle = 'States Library'
      ;
    for(const path of walkDirSync(libDir, eleventyConfig.directories.input)) {
        // TODO: should not override existing templates that create index.html
        // but there's no case so far.
        const isDirRoot = path === libDir
          , eleventyNavigation = {
                key: isDirRoot ? directoryTitle : path.slice(libDir.length),
                order: 2
            }
          , documentTitle  = isDirRoot
                ? directoryTitle
                : `${eleventyNavigation.key} - ${directoryTitle}`
          ;
        if(!isDirRoot)
            eleventyNavigation.parent = directoryTitle
        eleventyConfig.addTemplate(`${path}/${directoryTemplateFileName}`
              , directoryTemplate
              , { title: documentTitle, eleventyNavigation }
        );
    }

    return {
        pathPrefix
    }
};

export const config = {pathPrefix};
