---
title: Archive
eleventyNavigation:
  key: Archive
  title: Archive
  order: 4
---

# {{title}}

Historical, completed, and superseded documentation — kept for reference and architectural context.
For active design work and roadmaps, see [Planning]({{rootPath}}docs/development/planning/).

{% assign archivedPlanning = collections.all | groupPagesBySubdir: "/docs/archive/planning/" %}
{% if archivedPlanning.root.size > 0 or archivedPlanning.dirs.size > 0 %}
## planning/

{% if archivedPlanning.root.size > 0 %}
<ul>
{%- for doc in archivedPlanning.root %}
<li><a href="{{ doc.url | url }}">{{ doc.title | escape }}</a></li>
{%- endfor %}
</ul>
{% endif %}

{% for dir in archivedPlanning.dirs %}
### {{ dir.name }}

<ul>
{%- for doc in dir.items %}
<li>{% if doc.subPath != "" %}<code>{{ doc.subPath | escape }}</code> {% endif %}<a href="{{ doc.url | url }}">{{ doc.title | escape }}</a></li>
{%- endfor %}
</ul>
{% endfor %}
{% endif %}

{% assign otherArchive = collections.all | groupPagesBySubdir: "/docs/archive/", "/docs/archive/planning/" %}
{% if otherArchive.root.size > 0 %}
## Other Archived Documents

<ul>
{%- for doc in otherArchive.root %}
<li><a href="{{ doc.url | url }}">{{ doc.title | escape }}</a></li>
{%- endfor %}
</ul>
{% endif %}

{% for dir in otherArchive.dirs %}
{% if dir.name != "agentic-artefacts/" %}
## {{ dir.name }}

<ul>
{%- for doc in dir.items %}
<li>{% if doc.subPath != "" %}<code>{{ doc.subPath | escape }}</code> {% endif %}<a href="{{ doc.url | url }}">{{ doc.title | escape }}</a></li>
{%- endfor %}
</ul>
{% endif %}
{% endfor %}

{% assign thoughts = collections.all | groupPagesBySubdir: "/docs/archive/agentic-artefacts/thoughts/" %}
{% if thoughts.root.size > 0 or thoughts.dirs.size > 0 %}
## agentic-artefacts/thoughts/

{% if thoughts.root.size > 0 %}
<ul>
{%- for doc in thoughts.root %}
<li><a href="{{ doc.url | url }}">{{ doc.title | escape }}</a></li>
{%- endfor %}
</ul>
{% endif %}

{% for dir in thoughts.dirs %}
### {{ dir.name }}

<ul>
{%- for doc in dir.items %}
<li>{% if doc.subPath != "" %}<code>{{ doc.subPath | escape }}</code> {% endif %}<a href="{{ doc.url | url }}">{{ doc.title | escape }}</a></li>
{%- endfor %}
</ul>
{% endfor %}
{% endif %}
