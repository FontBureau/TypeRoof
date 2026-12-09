---
title: Planning
eleventyNavigation:
  parent: Developer Kit
  key: Planning
  title: Planning
  order: 10
---

# {{title}}

Design documents in preparation of future efforts.
Also: files to interact with agents and from interactions with agents.
Entries in **bold** are also linked in the sidebar navigation.

{% assign planning = collections.all | groupPagesBySubdir: "/docs/planning/", "/docs/planning/agentic-artefacts/" %}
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

{% assign thoughts = collections.all | groupPagesBySubdir: "/docs/planning/agentic-artefacts/thoughts/" %}
{% if thoughts.root.size > 0 or thoughts.dirs.size > 0 %}
## agentic-artefacts/thoughts/

{% if thoughts.root.size > 0 %}
<ul>
{%- for doc in thoughts.root %}
<li>{% if doc.hasNav %}<strong><a href="{{ doc.url | url }}">{{ doc.title | escape }}</a></strong>{% else %}<a href="{{ doc.url | url }}">{{ doc.title | escape }}</a>{% endif %}</li>
{%- endfor %}
</ul>
{% endif %}

{% for dir in thoughts.dirs %}
### {{ dir.name }}

<ul>
{%- for doc in dir.items %}
<li>{% if doc.subPath != "" %}<code>{{ doc.subPath | escape }}</code> {% endif %}{% if doc.hasNav %}<strong><a href="{{ doc.url | url }}">{{ doc.title | escape }}</a></strong>{% else %}<a href="{{ doc.url | url }}">{{ doc.title | escape }}</a>{% endif %}</li>
{%- endfor %}
</ul>
{% endfor %}
{% endif %}

