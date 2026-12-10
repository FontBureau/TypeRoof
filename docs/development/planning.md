---
title: Planning
eleventyNavigation:
  parent: Developer Kit
  key: Planning
  title: Planning
  order: 10
---

# {{title}}

Active design documents, architectural analyses, and roadmaps in preparation of future efforts.
Entries in **bold** are also linked in the sidebar navigation.

Completed, superseded, and historical planning documents (including archived agentic RPI artefacts) live in the [Archive]({{rootPath}}docs/archive/).

{% assign planning = collections.all | groupPagesBySubdir: "/docs/planning/" %}
{% if planning.root.size > 0 %}
## Root Planning

<ul>
{%- for doc in planning.root %}
<li>{% if doc.hasNav %}<strong><a href="{{ doc.url | url }}">{{ doc.title | escape }}</a></strong>{% else %}<a href="{{ doc.url | url }}">{{ doc.title | escape }}</a>{% endif %}</li>
{%- endfor %}
</ul>
{% endif %}

{% for dir in planning.dirs %}
## {{ dir.name }}

<ul>
{%- for doc in dir.items %}
<li>{% if doc.subPath != "" %}<code>{{ doc.subPath | escape }}</code> {% endif %}{% if doc.hasNav %}<strong><a href="{{ doc.url | url }}">{{ doc.title | escape }}</a></strong>{% else %}<a href="{{ doc.url | url }}">{{ doc.title | escape }}</a>{% endif %}</li>
{%- endfor %}
</ul>
{% endfor %}

