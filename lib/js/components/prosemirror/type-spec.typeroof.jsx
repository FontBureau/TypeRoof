import { Path, StateComparison, getEntry } from "../../metamodel.mjs";

import {
    _CommonContainerComponent,
    _BaseComponent,
    _BaseContainerComponent,
} from "../basics/component.mjs";

import {
    converter as culoriConverter,
    formatCss as culoriFormatCss,
    blend,
} from "../../vendor/culori/bundled/culori.mjs";

import { getColorFromPropertyValuesMap, enhanceContrast } from "../color.mjs";

import { getRegisteredPropertySetup } from "../registered-properties.mjs";
import {
    getStyleLinks,
    INTENT_STYLE_LINKS,
    MARK_STYLE_LINKS,
    INLINE_NODES_STYLE_LINKS,
} from "../registered-properties-definitions.mjs";

import {
    COLOR,
    GENERIC,
    LAYOUT,
    SPECIFIC,
    ProcessedPropertiesSystemMap,
} from "../registered-properties-definitions.mjs";

import {
    actorApplyCSSColors,
    actorApplyCssProperties,
    setTypographicPropertiesToSample,
    DIRECT_PROPERTY,
    REMOVE_PROPERTY,
} from "../actors/properties-util.mjs";

import { setLanguageTag } from "../language-tags.typeroof.jsx";

import { createIcon, createLabelAndIcon } from "../icons.mjs";

import { renderAxesParameterDisplay } from "../axes-parameters.mjs";

import { setBlockType, lift, wrapIn } from "prosemirror-commands";
import { toggleMark, removeMark } from "./commands.ts";

import {
    getPathOfTypes,
    getPathsOfTypes,
    getPathOfContentIndexes,
    getTypeSpecPropertiesIdMethod,
    getTypeSpecsMethod,
} from "./integration.typeroof.jsx";

import {
    getStyleLinkPropertiesId,
    getResolvablePathOfTypes,
} from "../layouts/type-stage/document-nodes-meta/derivations.mjs";
import {
    getStylePatchLinkForIntent,
    getStylePatchLinkForMark,
    getStylePatchTagForIntent,
} from "../type-spec/models.mjs";

import { applyHtmlAttrsBag as _applyHtmlAttrsBag } from "./html-attrs.ts";

import { modelTreeSegmentsToLogicalLevelSegments } from "../type-spec/paths.mjs";

import { CascadingMap } from "../cascading-map.mjs";

import cssEscape from "css.escape";

export function typeSpecGetFontMethod(changedMap, propertyValuesMap) {
    const fontPPSRecord = ProcessedPropertiesSystemMap.createSimpleRecord(
        SPECIFIC,
        "font",
    );
    const font = propertyValuesMap.has(fontPPSRecord.fullKey)
        ? propertyValuesMap.get(fontPPSRecord.fullKey)
        : // rootFont can't be ForeignKey.NULL
          this.getEntry("rootFont").value;
    return font;
}

class UIParametersDisplay extends _BaseComponent {
    constructor(widgetBus, extraClasses = [], customArgs = []) {
        // FIXME: depending on the type of the outer node, this might
        // better create <span> than <div> elements!
        const classes = ["ui-parameters-display", ...extraClasses],
            fontElement = widgetBus.domTool.createElement("div", {
                class: "ui-parameters-font",
            }),
            parametersElement = widgetBus.domTool.createElement(
                "div",
                { class: "ui-parameters-display_values" },
                "(insert parametrs here)",
            ),
            localElement = widgetBus.domTool.createElement(
                "div",
                {
                    class: classes.join(" "),
                    // This is super important to not interfere with
                    // cursor positioning of the browser and ProseMirror
                    contenteditable: "false",
                    // Since this lives within the structre of the document
                    // it would inherit the lang of the document, but, that's
                    // not necessarily correct. Until we internationalize
                    // the UI, it's save to assume that this has English
                    // content.
                    lang: "en",
                },
                [fontElement, parametersElement],
            );
        parametersElement;
        widgetBus.insertElement(localElement);
        super(widgetBus);
        this._element = localElement;
        this._parametersElement = parametersElement;
        this._fontElement = fontElement;
        this._customArgs = customArgs;
    }

    update(changedMap) {
        const typeSpecnion = (
                changedMap.has("properties@")
                    ? changedMap.get("properties@")
                    : this.getEntry("properties@")
            ).typeSpecnion,
            propertyValuesMap = typeSpecnion.getProperties();

        if (
            changedMap.has("properties@") ||
            changedMap.has("verboseFontVariationSettings")
        ) {
            renderAxesParameterDisplay(
                this._parametersElement,
                propertyValuesMap,
                {
                    verboseFontVariationSettings: this.getEntry(
                        "verboseFontVariationSettings",
                    ).value,
                    font: typeSpecGetFontMethod.call(
                        this,
                        changedMap,
                        propertyValuesMap,
                    ),
                },
            );
            // To get the backgroundColor, let's do the full blending of
            // all background colors that could be relevant here. This means,
            // we also resolve the alpha channels and, as a first, we need to
            // get the background colors of all parents typeSpecs.
            //
            // NOTE: I'm not sure this is correct but currently it is,
            // following the typeSpecs does not necessarily resolve the
            // actual layers the node is in. So this may require a second
            // look, once we have the means and an example of a more complex
            // documents.
            // This is also interesting as the background colors are not
            // inheritend ("eigen-properties").
            const backgroundColorPropertyName = `${COLOR}backgroundColor`,
                getDefault = (property) => {
                    return [true, getRegisteredPropertySetup(property).default];
                },
                defaultBackgroundColor = getDefault(
                    backgroundColorPropertyName,
                )[1];

            // first color is on top
            const colors = [];
            {
                let currentTypeSpecnion = { parentTypeSpecnion: typeSpecnion };
                do {
                    currentTypeSpecnion =
                        currentTypeSpecnion.parentTypeSpecnion;
                    const propertyValuesMap =
                            currentTypeSpecnion.getProperties(),
                        [backgroundColor] = getColorFromPropertyValuesMap(
                            backgroundColorPropertyName,
                            propertyValuesMap,
                            [defaultBackgroundColor],
                        );
                    if (backgroundColor !== null) colors.push(backgroundColor);
                } while (currentTypeSpecnion.parentTypeSpecnion !== null);
                // add white as bottom color.
                colors.push({ mode: "rgb", r: 1, g: 1, b: 1 });
            }
            colors.reverse();
            const backgroundColor = blend(colors, "normal"),
                // Try to get this from CSS, it is defined like:
                //      `:root {--parameters-label-color: #09f;}`
                computedStyle = this._domTool.constructor.getComputedStyle(
                    this._element,
                ),
                cssParametersLabelColor = computedStyle.getPropertyValue(
                    "--parameters-label-color",
                ),
                fallbackTextColor = {
                    mode: "oklch",
                    l: 0.669,
                    c: 0.18368,
                    h: 248.8066,
                }, // oklch(0.669 0.18368 248.8066) // #09f
                labelTextColor =
                    (cssParametersLabelColor !== "" &&
                        culoriConverter("oklch")(cssParametersLabelColor)) ||
                    fallbackTextColor,
                // TODO: check if background has changed before calculating etc.
                // but that requires caching the last value...
                enhancedContrastColor =
                    backgroundColor !== null
                        ? enhanceContrast(labelTextColor, backgroundColor)
                        : null;
            if (enhancedContrastColor)
                this._element.style.setProperty(
                    "--parameters-label-high-contrast-text-color",
                    culoriFormatCss(enhancedContrastColor),
                );
            else
                // unset, will fall-back to whatever CSS defines
                this._element.style.removeProperty(
                    "--parameters-label-high-contrast-text-color",
                );
        }
        if (changedMap.has("rootFont") || changedMap.has("properties@")) {
            // This also triggers when font changes in a parent trickle
            // down, so these properties should always be set correctly.
            const font = typeSpecGetFontMethod.call(
                this,
                changedMap,
                propertyValuesMap,
            );
            this._fontElement.textContent = font.nameVersion;
        }
    }
}

/**
 * innerElement and outerElement may be the same, but e.g. for
 * the display of parameters information in ProseMirror, we have
 * an inner element, which content is controlled by ProseMirror and an
 * outer element, which contains the inner elemenent, but also other
 * elements such as the parameters containing element. Some properties
 * conceptually belong to the inner element, such as font-paramters,
 * and some belong to the outer element, such as background-color and
 * margins.
 */
export class UIDocumentTypeSpecStyler extends _BaseComponent {
    constructor(
        widgetBus,
        innerElement,
        outerElement,
        pmNode = null /* Viewer does not provide this*/,
    ) {
        super(widgetBus);
        this.innerElement = innerElement;
        this.outerElement = outerElement;
        this.pmNode = pmNode;
        // Snapshot the pre-styler inline state (e.g. styles from the
        // document node's htmlAttrs bag, applied before this styler is
        // provisioned): cleanup restores exactly this instead of
        // wiping the whole attributes, so styles/attributes the styler
        // doesn't own survive.
        this._preStylerState = {
            innerStyle: innerElement.getAttribute("style"),
            outerStyle: outerElement.getAttribute("style"),
            outerLang: outerElement.getAttribute("lang"),
        };
        this._nodeAnchorName = null;
        {
            const nodePropertiesPath =
                this.widgetBus.getExternalName("nodeProperties@");
            this._nodeAnchorName = `--${cssEscape(nodePropertiesPath)}`;
            this.outerElement.style.setProperty(
                "--node-anchor-name",
                this._nodeAnchorName,
            );
        }
    }

    // Destroy hooks are the styler's way to participate in
    // styled→silent (noStyler) transitions: the inline styles and the
    // lang attribute it set are removed, so the element renders
    // inherit-only until another styler re-provisions.
    _cleanUp(keepNodeAnchor = true) {
        const restore = (element, attribute, value) => {
            if (value === null) element.removeAttribute(attribute);
            else element.setAttribute(attribute, value);
        };
        restore(this.innerElement, "style", this._preStylerState.innerStyle);
        restore(this.outerElement, "style", this._preStylerState.outerStyle);
        restore(this.outerElement, "lang", this._preStylerState.outerLang);
        // preserve the --node-anchor-name
        if (keepNodeAnchor && this._nodeAnchorName !== null)
            this.outerElement.style.setProperty(
                "--node-anchor-name",
                this._nodeAnchorName,
            );
        this.outerElement.removeAttribute("data-has-styler");
    }

    destroy() {
        this._cleanUp(false);
    }

    update(changedMap) {
        // A resolved spec with "noStyler" renders inherit-only: the
        // styler goes DORMANT — the inline styles and the lang
        // attribute it set are removed (same effect as destroy()) —
        // until the flag clears. Self-contained: the noStyler
        // dependency is declared on this widget (where present), so
        // silent transitions need no provisioning wake-up of the
        // parent — the viewer's attachment can't be woken by this
        // flag (it isn't declared there), which made the viewer's
        // styled↔silent provisioning branches unreachable before.
        if (
            this.widgetBus.wrapper.dependencyReverseMapping.has("noStyler") &&
            this.getEntry("noStyler").value === true
        ) {
            this._cleanUp();
            return;
        }
        this.outerElement.setAttribute("data-has-styler", "");
        // geometry from the nodeProperties@ channel (unregistered, may
        // be null until the root registers), style from properties@.
        const nodePropertiesEntry = changedMap.has("nodeProperties@")
                ? changedMap.get("nodeProperties@")
                : this.getEntry("nodeProperties@"),
            nodePropertiesMap =
                nodePropertiesEntry === null
                    ? new Map()
                    : nodePropertiesEntry.nodeProperties.getProperties(),
            innerPropertiesData = [
                [`${GENERIC}textAlign`, "text-align", ""],
                [`${GENERIC}direction`, "direction", ""],
                // from the node channel: the local inline padding and
                // column gap (unit-faithful pt, computed per node)
                [`${LAYOUT}paddingInlineStart`, "padding-inline-start", "pt"],
                [`${LAYOUT}paddingInlineEnd`, "padding-inline-end", "pt"],
            ],
            outerPropertiesData = [
                // using this to define a margin-top

                // FIXME: use baseFontSize and set absolutely in pt
                // just like lineLengthPT, as this depends on lineLengthPT
                // and it should be in the according size. ALTHOUGH, maybe
                // both should be based on the final fontSize value???
                // currently using baseFontSize would break the least
                // existing code!! It's not that important, however, as
                // em is calculated in the parent and the descendant inherits
                // the absolute value from the parent, so the number stays
                // stable in CSS inheritance terms.

                // from the node channel: the actual line width
                [`${LAYOUT}leading/line-height-em`, "--line-height", "em"],
                [`${GENERIC}blockMargins/start`, "--margin-block-start", ""],
                [`${GENERIC}blockMargins/end`, "--margin-block-end", ""],
                // width used to be on inner, but since the type labels
                // have moved to the block start instead of the side in
                // a grid layout, it's required on the outer element.
                [`${LAYOUT}width`, "width", "pt"],
            ],
            // Style from the typeSpecnion, geometry from the
            // nodeProperties@ channel — named layers, node wins on
            // collision (CascadingMap resolves first-match). Behavior-
            // identical to the former spread-merge (node keys spread
            // last, i.e. overrode); the layers make the two sources
            // inspectable (Phase 5b consumer polish).
            propertyValuesMap = new CascadingMap([
                ["node", nodePropertiesMap],
                [
                    "style",
                    (changedMap.has("properties@")
                        ? changedMap.get("properties@")
                        : this.getEntry("properties@")
                    ).typeSpecnion.getProperties(),
                ],
            ]),
            // Next sibling's node-properties map (its style facts are
            // in the cascade's typeSpec layer). Only present when a
            // next sibling exists — last child has no
            // nextNodeProperties@ wired. A wired id can still resolve
            // to a null entry transiently (sibling registration not
            // yet live; notFoundFallbackValue: null) — degrade to the
            // own-properties fallback, like a last child.
            nextPropertiesEntry =
                this.widgetBus.wrapper.dependencyReverseMapping.has(
                    "nextNodeProperties@",
                )
                    ? changedMap.has("nextNodeProperties@")
                        ? changedMap.get("nextNodeProperties@")
                        : this.getEntry("nextNodeProperties@")
                    : null,
            nextProperties =
                nextPropertiesEntry === null
                    ? null
                    : nextPropertiesEntry.nodeProperties.getProperties();
        // console.log(`${this}.update propertyValuesMap:`, ...propertyValuesMap.keys());
        if (changedMap.has("rootFont") || changedMap.has("properties@")) {
            // This also triggers when font changes in a parent trickle
            // down, so these properties should always be set correctly.
            const font = typeSpecGetFontMethod.call(
                this,
                changedMap,
                propertyValuesMap,
            );
            this.innerElement.style.setProperty(
                "font-family",
                `"${font.fullName}"`,
            );

            this.innerElement.style.setProperty(
                "--units-per-em",
                `${font.fontObject.unitsPerEm}`,
            );
            this.innerElement.style.setProperty(
                "--ascender",
                `${font.fontObject.ascender}`,
            );
            this.innerElement.style.setProperty(
                "--descender",
                `${font.fontObject.descender}`,
            );
        }

        // nodeProperties@/nextNodeProperties@ must trigger the apply
        // block as well: geometry CSS (width, padding-inline-*,
        // column-gap, column-width) is sourced from the node layer of
        // the cascade, and the lineHeightAfter/emAfter margin-end
        // branch reads the NEXT sibling's node properties — a pure
        // geometry change (column resize, gutter change, sibling
        // geometry) must not leave stale CSS on the element.
        if (
            changedMap.has("properties@") ||
            changedMap.has("nodeProperties@") ||
            changedMap.has("nextNodeProperties@") ||
            changedMap.has("verboseFontVariationSettings")
        ) {
            // , getDefault = property => [true, _getRegisteredPropertySetup(property).default]
            const innerColorPropertiesMap = [[`${COLOR}textColor`, "color"]],
                outerColorPropertiesMap = [
                    [`${COLOR}backgroundColor`, "background-color"],
                ],
                getDefault = (property) => {
                    for (const prefix of [`${GENERIC}blockMargins/`]) {
                        if (property.startsWith(prefix))
                            // This is a hack!
                            // FIXME(hack): consumer-side default for derived terminal keys (*/pt)
                            // that no style produced. The proper mechanism is DEMARCATION_FALLBACK:
                            // a third demarcation yielding into a scope-local, non-inheritable
                            // cascade layer (local > inherited > fallback > defaults) — override
                            // by precedence, no resolver changes, never a style fact. See
                            // docs/planning/compositor/DEMARCATION_FALLBACK.md. Delete this branch (and the
                            // blockMargins one above) once implemented.
                            return [true, `0pt`];
                    }

                    if (property.startsWith(LAYOUT))
                        // nodeProperties@ keys are unregistered by
                        // design; when absent (non-root scopes) the CSS
                        // property stays unset.
                        return [false, ""];
                    return [true, getRegisteredPropertySetup(property).default];
                };
            // console.log(`${this}.update propertyValuesMap ...`, ...propertyValuesMap.keys(), '!', propertyValuesMap);
            actorApplyCSSColors(
                this.innerElement,
                propertyValuesMap,
                getDefault,
                innerColorPropertiesMap,
            );

            actorApplyCSSColors(
                this.outerElement,
                propertyValuesMap,
                getDefault,
                outerColorPropertiesMap,
            );

            //  set properties to sample...
            // console.log(`${this.constructor.name}.update propertyValuesMap:`, ...propertyValuesMap);
            // Everything below can basically go only into this blog, as there
            // won't be the bottom kind of properties, at least not for
            // the example
            // console.log(`${this}.update(${[...changedMap.keys()].join(', ')}), propertyValuesMap:`, ...propertyValuesMap);
            // FIXME: also properties that are not explicitly set in here
            // should have a value!

            // only apply if >1
            // display must be block for a column-layout to work
            // we use `display:table` as a hack by default
            const columnCount = propertyValuesMap.get(`${GENERIC}columnCount`);
            if (columnCount && columnCount > 1) {
                innerPropertiesData.push(
                    [`${GENERIC}columnCount`, "column-count", ""],
                    [`${LAYOUT}columnGap`, "column-gap", "pt"],
                    [`${LAYOUT}columnWidth`, "column-width", "pt"],
                    [DIRECT_PROPERTY, "display", "block"],
                );
            } else {
                innerPropertiesData.push(
                    [REMOVE_PROPERTY, "column-count"],
                    [REMOVE_PROPERTY, "column-gap"],
                    [REMOVE_PROPERTY, "column-width"],
                    [REMOVE_PROPERTY, "display"],
                );
            }
            actorApplyCssProperties(
                this.innerElement,
                propertyValuesMap,
                getDefault,
                innerPropertiesData,
            );
            actorApplyCssProperties(
                this.outerElement,
                propertyValuesMap,
                getDefault,
                outerPropertiesData,
            );
            setTypographicPropertiesToSample(
                this.innerElement,
                propertyValuesMap,
                true, // skipFontSize: we need it in outerElement!
                {
                    verboseFontVariationSettings: this.getEntry(
                        "verboseFontVariationSettings",
                    ).value,
                    font: typeSpecGetFontMethod.call(
                        this,
                        changedMap,
                        propertyValuesMap,
                    ),
                },
            );
            setLanguageTag(this.outerElement, propertyValuesMap);

            // If margin-end unit is 'lineHeightAfter' or 'emAfter', the
            // value must be computed from the next sibling's typeSpecnion.
            // actorApplyCssProperties will have set --margin-block-end to
            // the default (0) since createMargin returns null for *After
            // units. Fall back to current propertyValuesMap when the next
            // sibling resolves to the same TypeSpec (deduplicated). CSS
            // handles the last-child case via :not(:last-child).
            const marginEndUnit = propertyValuesMap.get(
                `${GENERIC}blockMargins/end/unit`,
            );
            if (
                marginEndUnit === "lineHeightAfter" ||
                marginEndUnit === "emAfter"
            ) {
                const nsProps = nextProperties ?? propertyValuesMap,
                    marginEndValue = propertyValuesMap.get(
                        `${GENERIC}blockMargins/end/value`,
                    ),
                    nsFontSize = nsProps.get(`${GENERIC}fontSize`),
                    nsLineHeightEm = nsProps.get(
                        `${LAYOUT}leading/line-height-em`,
                    );
                if (
                    marginEndValue !== null &&
                    marginEndValue !== undefined &&
                    nsFontSize !== null &&
                    nsFontSize !== undefined
                ) {
                    const computed =
                        marginEndUnit === "lineHeightAfter"
                            ? `${
                                  marginEndValue * nsLineHeightEm * nsFontSize
                              }pt`
                            : `${marginEndValue * nsFontSize}pt`;
                    this.outerElement.style.setProperty(
                        "--margin-block-end",
                        computed,
                    );
                }
            }

            // putting font-size on the outer element, that way, we can use
            // EM also on the outer element.
            const fontSizeName = `${GENERIC}fontSize`;
            if (propertyValuesMap.has(fontSizeName))
                this.outerElement.style.setProperty(
                    "font-size",
                    `${propertyValuesMap.get(fontSizeName)}pt`,
                );
            else this.outerElement.style.removeProperty("font-size");
        }
    }
}

class NodeTypeSpecLabel extends _BaseComponent {
    constructor(widgetBus, typeSpecPath, nodeTypeName, nodePropertiesPath) {
        super(widgetBus);
        this._typeSpecPath = typeSpecPath;
        this._nodeTypeName = nodeTypeName;
        const h = widgetBus.domTool.h;

        const anchorName = `--${cssEscape(nodePropertiesPath)}`;
        this.element = (
            <div class="ui_type_spec_label">
                <span>[…]</span>
            </div>
        );
        this.element.style.positionAnchor = anchorName;
        this.label = this.element.querySelector("span");
        this._insertElement(this.element);
    }

    update(changedMap) {
        if (
            changedMap.has("nodeSpecToTypeSpec") ||
            changedMap.has("typeSpecLabel")
        ) {
            let label = null;
            const nodeSpecToTypeSpec = changedMap.has("nodeSpecToTypeSpec")
                ? changedMap.get("nodeSpecToTypeSpec")
                : this.getEntry("nodeSpecToTypeSpec");
            if (nodeSpecToTypeSpec.has(this._nodeTypeName)) {
                const edgeLabel = nodeSpecToTypeSpec
                    .get(this._nodeTypeName)
                    .get("label").value;
                if (edgeLabel !== "") label = edgeLabel;
            }

            const typeSpecLabel = (
                changedMap.has("typeSpecLabel")
                    ? changedMap.get("typeSpecLabel")
                    : this.getEntry("typeSpecLabel")
            ).value;

            if (label === null) label = this._nodeTypeName;

            this.element.setAttribute(
                "title",
                `${label} :: Node ${this._nodeTypeName} :: ` +
                    `TypeSpec ${typeSpecLabel !== "" ? " " + typeSpecLabel : ""} ` +
                    `/${modelTreeSegmentsToLogicalLevelSegments(this._typeSpecPath.parts).join("/")}`,
            );
            this.label.textContent = label;
        }
        if (changedMap.has("editingTypeSpec")) {
            const editingTypeSpec = changedMap.get("editingTypeSpec");
            let isActive = false;
            if (!editingTypeSpec.isEmpty) {
                // make it explicitly relative, so equals works...
                // FIXME: should rather fix the equals method!
                isActive = this._typeSpecPath.equals(
                    Path.fromParts(".", ...editingTypeSpec.value.parts),
                );
            }
            this.element.classList[isActive ? "add" : "remove"](
                "ui_type_spec-editing",
            );
        }
    }
}

export class UIDocumentNodeOutfitter extends _BaseContainerComponent {
    constructor(
        widgetBus,
        _zones,
        structuralElements,
        typeSpecPath,
        pmNode,
        originTypeSpecPath,
        getPos,
        nodeOutfitterOptions = { typeSpecLabels: false },
    ) {
        // The outer zone must exist for wrapper initialization even
        // when structuralElements.outer === structuralElements.inner
        // (e.g. reproducing atoms): _initWrapper resolves zones eagerly,
        // and the activationTests of the outer-zone widgets
        // (UIParametersDisplay, NodeTypeSpecLabel) prevent actual use
        // in that case — nothing is inserted into the element.
        const zones = new Map([..._zones, ["outer", structuralElements.outer]]);

        super(widgetBus, zones);
        this._structuralElements = structuralElements;
        // could kind of extract this from properties@
        this._typeSpecPath = typeSpecPath;
        this._pmNode = pmNode;
        this._originTypeSpecPath = originTypeSpecPath; // required for getTypeSpecPropertiesIdMethod
        this._getPos = getPos;
        this._nodeOutfitterOptions = nodeOutfitterOptions;

        this._nextProperties = null;
        this._nextNodeProperties = null; // cached next-sibling nodeProperties@ id
        this._nodeProperties = null; // cached nodeProperties@ id (rebuild probe)
        // approach (a) phase 4: inline nodes route their styling to
        // the mark channel — the cached styleLinkProperties@ id of
        // the inlineNodesStyleLinks edge (rebuild probe, like
        // _nodeProperties above)
        this._inlineStyleLinkPropertiesId = null;
        this._lastSilent = null;
        {
            const initialWidgets = this._staticWidgets;
            this._initialWidgetsAmount = initialWidgets.length;
            this._initWidgets(initialWidgets); // put widgetWrappers into this._widgets
        }
    }

    get pmNode() {
        return this._pmNode;
    }

    get _staticWidgets() {
        return [
            [
                {
                    zone: "outer",
                    // outer === inner (e.g. reproducing atoms): the outer
                    // zone doesn't exist, widgets must not activate;
                    // their contents are view-managed, inserting would
                    // corrupt them (and trigger PM reparses).
                    activationTest: (getEntry) =>
                        this._structuralElements.outer !==
                            this._structuralElements.inner &&
                        getEntry("showParameters").value,
                },
                [
                    [
                        this.widgetBus.getExternalName("properties@"),
                        "properties@",
                    ],
                    [this.widgetBus.getExternalName("rootFont"), "rootFont"],
                    [
                        this.widgetBus.getExternalName(
                            "verboseFontVariationSettings",
                        ),
                        "verboseFontVariationSettings",
                    ],
                    // Read in the activationTest.
                    ["showParameters"],
                ],
                UIParametersDisplay,
                ["ui_type_spec_ramp"],
            ],
        ];
    }

    // A resolved spec with "noStyler" renders inherit-only: the
    // outfitter's dynamic styler widget is not provisioned (the
    // subscription still exists for its marks, which resolve style
    // links from this spec regardless).
    _isSilent() {
        return this.getEntry("noStyler").value === true;
    }

    _createStylerWidgetDefinition() {
        // nextProperties which we, at this point, hopefully always, can
        // determine using pmNode, parenContent and pmNode-Index => I hope
        // we can't/won't create clashes with nodes that exist as duplicates,
        // but I believe, PM wouldn't accept that anyways, metamodel would,
        // so we should not do that ...!

        const ownProperties = this.widgetBus.getExternalName("properties@"),
            stylerDependencies = [
                [ownProperties, "properties@"],
                [this.widgetBus.getExternalName("rootFont"), "rootFont"],
                // I'm not so sure this is required at all!
                [
                    this.widgetBus.getExternalName("parentContent"),
                    "parentContent",
                ],
                [
                    this.widgetBus.getExternalName(
                        "verboseFontVariationSettings",
                    ),
                    "verboseFontVariationSettings",
                ],
            ];

        // The per-document-node channel: the editor consumes the same
        // per-node property maps as the viewer. this._nodeProperties is
        // set by _checkNodeProperties (called in _provisionWidgets before
        // this definition is built); fall back to a fresh computation on
        // the initial provision. If the id has no live registration
        // (transient edit state) the protocol's notFoundFallbackValue:null
        // degrades the styler to an empty node layer, as before.
        stylerDependencies.push([
            this._nodeProperties ?? this._documentNodePathId(),
            "nodeProperties@",
        ]);

        // Conditionally include the next sibling's nodeProperties
        // (which carry its style facts via the typeSpec layer) for
        // resolving lineHeightAfter/emAfter margin units. The
        // node-properties channel is the single source: fontSize comes
        // through its typeSpec layer, leading through the layout keys.
        if (this._nextNodeProperties !== null)
            stylerDependencies.push([
                this._nextNodeProperties,
                "nextNodeProperties@",
            ]);

        return [
            {},
            stylerDependencies,
            UIDocumentTypeSpecStyler,
            this._structuralElements.inner,
            this._structuralElements.outer,
        ];
    }

    // approach (a) phase 4 — the channel split: INLINE nodes
    // (pmNode.isInline — metamodel inline specs, reproducing atoms
    // and default-schema inline types alike) style like MARKS via
    // the styleLinkProperties@ merge channel; blocks keep the
    // per-node typeSpec styler (UIDocumentTypeSpecStyler below).
    _isInlineNode() {
        return this._pmNode !== null && this._pmNode.isInline === true;
    }

    // The inline node's styleLinkProperties@ id: the
    // inlineNodesStyleLinks edge of the CONTAINING typeSpec (the
    // same resolution mark subscriptions use — pathOfTypes without
    // the own typeKey), keyed by the node type name. Absence or a
    // declaration edge (empty stylePatch) resolves null: NO styler —
    // the element renders inherit-only (the containing context's
    // cascade). Recomputed per call; cached + compared by
    // _checkInlineStyleLink to detect changes (edge edits).
    _inlineStyleLinkPropertiesIdFor() {
        const view = this.widgetBus.getWidgetById("proseMirror").view,
            resolved = view.state.doc.resolve(this._getPos()),
            ownPathOfTypes = getPathOfTypes(
                resolved.path,
                this._pmNode.type.name,
            ),
            // approach (a) phase 6: the containing chain runs through
            // getResolvablePathOfTypes — nested inline chains (cite
            // inside generic-inline) would otherwise still end at an
            // entry-less key and fall to the ROOT spec.
            containingPathOfTypes = getResolvablePathOfTypes(
                this.getEntry("nodeSpecToTypeSpec"),
                ownPathOfTypes.slice(0, -1),
            ),
            containingTypeSpecPath = this._getTypeSpecPropertiesId(
                containingPathOfTypes,
                true /* asPath */,
            ),
            containingTypeSpecProperties = this._getTypeSpecPropertiesId(
                containingPathOfTypes,
            ),
            links = getEffectiveStyleLinks(
                this.widgetBus,
                containingTypeSpecProperties,
                INLINE_NODES_STYLE_LINKS,
            ),
            edge = links.get(this._pmNode.type.name);
        if (edge === undefined || edge.get("stylePatch").value === "")
            return null;
        return getStyleLinkPropertiesId(
            this.widgetBus,
            containingTypeSpecPath,
            "inlineNodesStyleLinks",
            this._pmNode.type.name,
        );
    }

    // Mirrors _checkNodeProperties: recompute the
    // styleLinkProperties@ id and report whether it changed since
    // the last provision (the id is the inline styler wrapper's
    // identity — an edge edit rebuilds it).
    _checkInlineStyleLink(/*compareResult*/) {
        if (!this._isInlineNode()) return false;
        const inlineStyleLinkPropertiesId =
                this._inlineStyleLinkPropertiesIdFor(),
            hasChanged =
                this._inlineStyleLinkPropertiesId !==
                inlineStyleLinkPropertiesId;
        if (hasChanged)
            this._inlineStyleLinkPropertiesId = inlineStyleLinkPropertiesId;
        return hasChanged;
    }

    _createInlineStyleStylerWidgetDefinition() {
        const styleLinkPropertiesId = this._inlineStyleLinkPropertiesId,
            // initial provision before any _checkInlineStyleLink:
            // derive now (the definition may be built first on the
            // initial pass)
            idToUse =
                styleLinkPropertiesId ?? this._inlineStyleLinkPropertiesIdFor();
        if (idToUse === null)
            // no edge / a declaration: NO styler (inherit-only)
            return null;
        return [
            {},
            [
                [idToUse, "properties@"],
                ["/font", "rootFont"],
                ["verboseFontVariationSettings"],
            ],
            UIDocumentStyleStyler,
            this._structuralElements.inner,
        ];
    }

    _createLableWidgetDefinition() {
        return [
            {
                // NOTE: zone could be the anchor pool, very straight
                // forward AND would be implementable in the viewer
                // the same, could be a quick fix for a big problem.
                zone: "anchor-targets-container",
                // If the `typeSpecLabels` option is a function it is
                // treated itself as the activationTest function,
                // leaving it to the caller how to implement it. It
                // receives the dependency-enforcing getEntry as its
                // argument (see ComponentWrapper._activationTestGetEntry).
                // Otherwise, the activationTest will only return true
                // if the value of the option is strictly `true`;
                activationTest: (getEntry) => {
                    // see UIParametersDisplay above: no outer zone
                    // when outer === inner
                    if (
                        this._structuralElements.outer ===
                        this._structuralElements.inner
                    )
                        return false;
                    if (
                        typeof this._nodeOutfitterOptions?.typeSpecLabels ===
                        "function"
                    )
                        return this._nodeOutfitterOptions.typeSpecLabels(
                            getEntry,
                        );
                    return this._nodeOutfitterOptions.typeSpecLabels === true;
                },
            },
            [
                [
                    this._typeSpecPath.append("label").toString(),
                    "typeSpecLabel",
                ],
                [
                    this.widgetBus.getExternalName("nodeSpecToTypeSpec"),
                    "nodeSpecToTypeSpec",
                ],
                ["editingTypeSpec"],
                // Read in the activationTest (indirectly, via the
                // typeSpecLabels option function).
                ["showNodeTypeSpecLabels"],
            ],
            NodeTypeSpecLabel,
            this._typeSpecPath.toRelative(this._originTypeSpecPath),
            this._pmNode.type.name,
            this._nodeProperties ?? this._documentNodePathId(),
        ];
    }

    _createWidgetDefinitions() {
        // inline nodes (approach (a) phase 4): the style-link styler
        // ONLY — no labels/parameters (the operator: inline nodes
        // need neither; the single-element DOM keeps the outer-zone
        // widgets inactive anyway, and nothing may be appended to
        // the element).
        if (this._isInlineNode()) {
            const definition = this._createInlineStyleStylerWidgetDefinition();
            return definition === null ? [] : [definition];
        }
        return [
            this._createStylerWidgetDefinition(),
            this._createLableWidgetDefinition(),
        ];
    }

    // requires this.getEntry(nodeSpecToTypeSpecName),
    _getTypeSpecPropertiesId = getTypeSpecPropertiesIdMethod;

    // The per-document-node nodeProperties@ registration id for this
    // node: the absolute document-node path. Composed as the resolved
    // document model path (read off the widget bus's "document"
    // dependency — the codebase idiom, no baked-in path) + content/<i>
    // segments from the PM resolved path's sibling indexes — the same
    // keys the meta tree (document-nodes-meta) uses for its per-node
    // rootPaths/registration ids (verified: model content keys are the
    // PM sibling indexes). Recomputed on each call; callers cache and
    // compare to detect a changed id (node moved/re-resolved).
    _documentNodePathId(pos = null) {
        const view = this.widgetBus.getWidgetById("proseMirror").view,
            resolved = view.state.doc.resolve(pos ?? this._getPos()),
            indexes = getPathOfContentIndexes(resolved.path),
            segments = indexes.map((i) => `content/${i}`).join("/"),
            documentPath = this.widgetBus.getExternalName("document");
        return (
            `nodeProperties@${documentPath}` + (segments ? `/${segments}` : "")
        );
    }

    // Mirrors _checkNextProperties: recompute the nodeProperties@ id and
    // report whether it changed since the last provision. PM NodeViews
    // persist across edits/moves, so the id is NOT wrapper-lifetime-
    // stable (unlike the viewer, which excludes nodeProperties@ from its
    // rebuild check). Caches the id for _createWidgetDefinitions.
    _checkNodeProperties(/*compareResult*/) {
        const nodeProperties = this._documentNodePathId(),
            hasChanged = this._nodeProperties !== nodeProperties;
        if (hasChanged) this._nodeProperties = nodeProperties;
        return hasChanged;
    }

    _checkNextProperties(/*compareResult*/) {
        // NOTE: if this._nextProperties is null it must be set in here!

        // `parentContent` we actually do set in the parent! and if it changes (ever) we would
        // expect parent to re-initialize this!
        // [this.widgetBus.getExternalName("parentContent"), "parentContent"],
        // const changedMap = this._getChangedMapFromCompareResult(compareResult);
        // => TODO: we could use the none-presence of `parentContent` as an
        // indicator that we don't need to check further.

        const view = this.widgetBus.getWidgetById("proseMirror").view;
        const nodePos = this._getPos();
        // Resolve the position

        const nextPos = nodePos + this._pmNode.nodeSize;
        let nextPathOfTypes = null;
        let nextNode = null;
        let nextResolved = null;
        // 3. Ensure we haven't walked off the end of the document
        if (nextPos < view.state.doc.content.size) {
            // 4. Resolve the calculated position
            nextResolved = view.state.doc.resolve(nextPos);

            // 5. Look at the node sitting exactly at this new position
            nextNode = nextResolved.nodeAfter;

            if (nextNode) {
                nextPathOfTypes = getPathOfTypes(
                    nextResolved.path,
                    nextNode.type.name,
                );
            }
        }

        const nextTypeSpecProperties =
                nextPathOfTypes !== null
                    ? this._getTypeSpecPropertiesId(nextPathOfTypes)
                    : null,
            // The next sibling's node-properties id: the document-node
            // path at its position (null when there's no next sibling).
            nextNodePropertiesId =
                nextNode !== null ? this._documentNodePathId(nextPos) : null,
            hasChanged =
                this._nextProperties !== nextTypeSpecProperties ||
                this._nextNodeProperties !== nextNodePropertiesId;
        if (hasChanged) {
            // update the cached values as well
            this._nextProperties = nextTypeSpecProperties;
            this._nextNodeProperties = nextNodePropertiesId;
        }
        return hasChanged;
    }

    // NOTE: I adopted the pattern of intial widgets and dynamic widgets
    // from the pattern in UILeadingAlgorithm in components/type-spec/fundamentals.mjs
    _provisionWidgets(compareResult) {
        const removedDynamicWidgets = this._widgets.splice(
            this._initialWidgetsAmount,
            Infinity,
        );
        const requiresFullInitialUpdate = super._provisionWidgets.call(this);

        // figure out the nextNodeProperties@ of this._pmNode and if
        // they have changed, rebuild the UIDocumentTypeSpecStyler.

        const silentChanged = this._lastSilent !== this._isSilent();
        this._lastSilent = this._isSilent();
        const requireUpdateDynamicWidget =
            this._checkNextProperties(compareResult) ||
            this._checkNodeProperties(compareResult) ||
            // inline nodes: the styleLinkProperties@ id is the styler
            // wrapper's identity — an edge edit rebuilds it
            this._checkInlineStyleLink(compareResult) ||
            silentChanged ||
            removedDynamicWidgets.length === 0; // is initial
        // do we need to replace/renew the dynamic widget
        if (!requireUpdateDynamicWidget) {
            // don't change
            this._widgets.push(...removedDynamicWidgets);
            removedDynamicWidgets.splice(0, Infinity);
        } else if (this._isSilent()) {
            // silent: no styler widget definition; destroyed leftovers
            // below clear the element's inline styles.
        } else {
            const widgetDefinitions = this._createWidgetDefinitions();
            this._initWidgets(widgetDefinitions); // pushes into this._widgets
        }

        for (const widgetWrapper of removedDynamicWidgets)
            this._destroyWidget(widgetWrapper);

        for (const widgetWrapper of this._widgets.slice(
            this._initialWidgetsAmount,
        )) {
            const isActive = widgetWrapper.widget !== null;
            if (!isActive) {
                // if new, initialize ..
                this._createWidget(widgetWrapper);
                requiresFullInitialUpdate.add(widgetWrapper);
            }
        }

        return requiresFullInitialUpdate;
    }
}

export class UIDocumentUnknownStyleStyler extends _BaseComponent {
    _CLASS = "unknown-style";
    constructor(widgetBus, element) {
        super(widgetBus);
        this.element = element;
        this.element.classList.add(this._CLASS);
    }
    destroy() {
        this.element.classList.remove(this._CLASS);
    }
}

export class UIDocumentStyleStyler extends _BaseComponent {
    constructor(widgetBus, element) {
        super(widgetBus);
        this.element = element;
    }
    destroy() {
        this.element.style = "";
    }
    update(changedMap) {
        const propertiesData = [[`${GENERIC}direction`, "direction", ""]],
            propertyValuesMap = (
                changedMap.has("properties@")
                    ? changedMap.get("properties@")
                    : this.getEntry("properties@")
            ).typeSpecnion.getProperties();
        // console.log(`${this}.update propertyValuesMap:`, ...propertyValuesMap.keys());
        if (changedMap.has("rootFont") || changedMap.has("properties@")) {
            // This also triggers when font changes in a parent trickle
            // down, so these properties should always be set correctly.
            const fontPPSRecord =
                ProcessedPropertiesSystemMap.createSimpleRecord(
                    SPECIFIC,
                    "font",
                );
            const font = propertyValuesMap.has(fontPPSRecord.fullKey)
                ? propertyValuesMap.get(fontPPSRecord.fullKey)
                : // rootFont can't be ForeignKey.NULL
                  this.getEntry("rootFont").value;
            this.element.style.setProperty("font-family", `"${font.fullName}"`);
            this.element.style.setProperty(
                "--units-per-em",
                `${font.fontObject.unitsPerEm}`,
            );
            this.element.style.setProperty(
                "--ascender",
                `${font.fontObject.ascender}`,
            );
            this.element.style.setProperty(
                "--descender",
                `${font.fontObject.descender}`,
            );
        }

        if (
            changedMap.has("properties@") ||
            changedMap.has("verboseFontVariationSettings")
        ) {
            // , getDefault = property => [true, _getRegisteredPropertySetup(property).default]
            const colorPropertiesMap = [
                    ["colors/backgroundColor", "background-color"],
                    ["colors/textColor", "color"],
                ],
                getDefault = (property) => {
                    return [true, getRegisteredPropertySetup(property).default];
                };
            // console.log(`${this}.update propertyValuesMap ...`, ...propertyValuesMap.keys(), '!', propertyValuesMap);
            actorApplyCSSColors(
                this.element,
                propertyValuesMap,
                getDefault,
                colorPropertiesMap,
            );
            //  set properties to sample...
            // console.log(`${this.constructor.name}.update propertyValuesMap:`, ...propertyValuesMap);
            // Everything below can basically go only into this blog, as there
            // won't be the bottom kind of properties, at least not for
            // the example
            // console.log(`${this}.update(${[...changedMap.keys()].join(', ')}), propertyValuesMap:`, ...propertyValuesMap);
            // FIXME: also properties that are not explicitly set in here
            // should have a value!
            actorApplyCssProperties(
                this.element,
                propertyValuesMap,
                getDefault,
                propertiesData,
            );
            setTypographicPropertiesToSample(
                this.element,
                propertyValuesMap,
                false,
                {
                    verboseFontVariationSettings: this.getEntry(
                        "verboseFontVariationSettings",
                    ).value,
                    font: typeSpecGetFontMethod.call(
                        this,
                        changedMap,
                        propertyValuesMap,
                    ),
                },
            );
            setLanguageTag(this.element, propertyValuesMap);
        }
    }
}

/**
 * Being registered with the id "typeSpecSubscriptionsRegistry"
 * this provides the interfaces:
 *    Used by ProsemirrorNodeView:
 *      - subscribe(domElement, pathOfTypes, structuralElements)
 *      - unsubscribe(domElement)
 *    Used by ProsemirrorMarkView:
 *      - subscribeMark(domElement, mark)
 *      - unsubscribeMark(domElement)
 */
export class TypeSpecSubscriptions extends _CommonContainerComponent {
    constructor(
        widgetBus,
        _zones,
        originTypeSpecPath,
        nodeOutfitterOptions = {},
        proseMirrorID,
    ) {
        // Used via UIDocumentNodeOutfitter for NodeTypeSpecLabel
        const anchorTargetsContainer =
            widgetBus.getWidgetById(proseMirrorID).anchorTargetsContainer;
        const zones = new Map([
            ..._zones,
            ["anchor-targets-container", anchorTargetsContainer],
        ]);
        super(widgetBus, zones);
        this._originTypeSpecPath = originTypeSpecPath;
        this._subscribers = new Map();

        this._newlySubscribedMarks = new Map();
        this._marksDomObserver = new MutationObserver(
            this._checkNewlySubscribedMarks.bind(this),
        );
        this._styleSubscribers = new Map();
        // Intent -> tag correction machinery (see _flushMarkTagCorrections)
        this._markTagCorrectionFlushScheduled = false;
        this._nodeOutfitterOptions = Object.assign(
            {
                typeSpecLabels: false,
            },
            nodeOutfitterOptions,
        );
        this._proseMirrorID = proseMirrorID;
        // Guards the scheduled callbacks (rAF/timeout/microtask) that
        // can't be cancelled once queued — they must no-op after
        // destroy instead of touching the torn-down component.
        this._destroyed = false;
    }

    destroy() {
        this._destroyed = true;
        this._marksDomObserver.disconnect();
        super.destroy();
    }

    get dependencies() {
        const dependencies = super.dependencies;
        dependencies.add(this.widgetBus.getExternalName("nodeSpecToTypeSpec"));
        return dependencies;
    }
    get modelDependencies() {
        const dependencies = super.modelDependencies;
        dependencies.add(this.widgetBus.getExternalName("nodeSpecToTypeSpec"));
        return dependencies;
    }

    _getEffectiveStyleLinks(typeSpecProperties, prefix = INTENT_STYLE_LINKS) {
        return getEffectiveStyleLinks(
            this.widgetBus,
            typeSpecProperties,
            prefix,
        );
    }

    // The applicable style-link for a mark, as [fieldName, key] or null.
    // Intents resolve from intentStyleLinks (by data-style-name), schema
    // marks from markStyleLinks (by mark type name); the field name is
    // required to build the styleLinkProperties@ id path.
    // An edge with an EMPTY stylePatch is a declaration, not a style
    // (symmetric with getWrapMarks): null — the unknown-style fallback
    // applies, no styler writes properties onto the mark wrapper
    // (the UA default styling of semantic tags survives).
    _getStylePatchLinkForMark(typeSpecProperties, mark) {
        const styleName = mark.attrs["data-style-name"],
            isIntent = styleName !== undefined,
            links = this._getEffectiveStyleLinks(
                typeSpecProperties,
                isIntent ? INTENT_STYLE_LINKS : MARK_STYLE_LINKS,
            ),
            key = isIntent
                ? getStylePatchLinkForIntent(links, styleName)
                : getStylePatchLinkForMark(links, mark);
        if (key === null) return null;
        if (links.get(key).get("stylePatch").value === "") return null;
        return [isIntent ? "intentStyleLinks" : "markStyleLinks", key];
    }

    // The tag an intent mark is bound to via the applicable
    // TypeSpec's style-link edges, or null (renders as default span).
    _resolveIntentTag(typeSpecProperties, mark) {
        return getStylePatchTagForIntent(
            this._getEffectiveStyleLinks(typeSpecProperties),
            mark.attrs["data-style-name"],
        );
    }

    _getStyleLinkPropertiesId(typeSpecProperties, styleLinkEntry) {
        if (styleLinkEntry === null)
            // no applicable edge: the unknown-style fallback applies
            return null;
        const [fieldName, styleLink] = styleLinkEntry,
            typeSpecPropertiesPath = Path.fromString(
                typeSpecProperties.slice("typeSpecProperties@".length),
            );
        return getStyleLinkPropertiesId(
            this.widgetBus,
            typeSpecPropertiesPath,
            fieldName,
            styleLink,
        );
    }

    _createStyleStylerWrapper(styleLinkProperties, domElemment) {
        const settings = {},
            dependencyMappings =
                styleLinkProperties === null
                    ? []
                    : [
                          [styleLinkProperties, "properties@"],
                          ["/font", "rootFont"],
                          ["verboseFontVariationSettings"],
                      ],
            Constructor =
                styleLinkProperties === null
                    ? UIDocumentUnknownStyleStyler
                    : UIDocumentStyleStyler,
            args = [domElemment];
        return this._initWrapper(
            this._childrenWidgetBus,
            settings,
            dependencyMappings,
            Constructor,
            ...args,
        );
    }

    _createStyleSubscription(
        domElement,
        parentSubscription,
        mark,
        styleLinkPropertiesId = null,
    ) {
        // if styleLinkPropertiesId === null
        const widgetWrapper = this._createStyleStylerWrapper(
            styleLinkPropertiesId,
            domElement,
        );
        return {
            widgetWrapper,
            mark,
            styleLinkPropertiesId,
            parentSubscription, // only used in _unregisterStyleSubscription
        };
    }

    _registerStyleSubscription(
        domElement,
        parentSubscription,
        styleSubscription,
    ) {
        this._styleSubscribers.set(domElement, styleSubscription);
        parentSubscription.styles.add(domElement);
    }

    _unregisterStyleSubscription(domElement) {
        if (!this._styleSubscribers.has(domElement)) return;
        const { parentSubscription } = this._styleSubscribers.get(domElement);
        this._styleSubscribers.delete(domElement);
        parentSubscription.styles.delete(domElement);
    }

    // The nearest subscribed ancestor's subscription, or null. Marks
    // render as NESTED elements (chain elements stack marks since the
    // structure-marks design): an inner mark's parent element is
    // another MARK element, not a subscribed node element — walk up
    // to the nearest node subscription for the styling context.
    _getParentSubscription(domElement) {
        let parent = domElement.parentElement;
        while (parent !== null) {
            const subscription = this._subscribers.get(parent);
            if (subscription !== undefined) return subscription;
            parent = parent.parentElement;
        }
        return null;
    }

    // true when the mark's style link is a DECLARATION: an edge with
    // an EMPTY stylePatch (management-surface entry, see the state's
    // markStyleLinks on the tag-* marks). Declarations are not
    // styles: no styler at all — the viewer skips them too (the
    // unknown-style marker is reserved for marks with NO edge).
    _hasStyleLinkDeclaration(typeSpecProperties, mark) {
        const styleName = mark.attrs["data-style-name"],
            isIntent = styleName !== undefined,
            links = this._getEffectiveStyleLinks(
                typeSpecProperties,
                isIntent ? INTENT_STYLE_LINKS : MARK_STYLE_LINKS,
            ),
            key = isIntent ? styleName : mark.type.name;
        return links.has(key) && links.get(key).get("stylePatch").value === "";
    }

    // true when the subscription was finalized; false: the element is
    // not attached to a subscribed ancestor yet — keep it pending,
    // the sweeps finalize on attach.
    _finalizeMarkSubscription(domElement, mark) {
        const parentSubscription = this._getParentSubscription(domElement);
        if (parentSubscription === null) return false;
        // viewer parity: UIDocumentTextRun anchors marks at the
        // containing spec (getResolvablePathOfTypes), hence the
        // subscription's containingTypeSpecProperties — NOT the
        // node's own typeSpecProperties.
        const typeSpecProperties =
                parentSubscription.containingTypeSpecProperties,
            styleLinkEntry = this._getStylePatchLinkForMark(
                typeSpecProperties,
                mark,
            );
        if (
            styleLinkEntry === null &&
            this._hasStyleLinkDeclaration(typeSpecProperties, mark)
        )
            // a declaration is finalized with nothing to do: no
            // styler, no unknown-style class (symmetric with the
            // viewer's styleLinkName-null skip)
            return true;
        const styleLinkPropertiesId = this._getStyleLinkPropertiesId(
                typeSpecProperties,
                styleLinkEntry,
            ),
            styleSubscription = this._createStyleSubscription(
                domElement,
                parentSubscription,
                mark,
                styleLinkPropertiesId,
            );
        this._registerStyleSubscription(
            domElement,
            parentSubscription,
            styleSubscription,
        );
        this._updateDOM(() =>
            this._activateWidget(styleSubscription.widgetWrapper),
        );
        return true;
    }

    // ProseMirror creates mark views context-free: the tag binding
    // of an intent mark (via the applicable TypeSpec) is only resolvable
    // once the element is attached. Where the resolved tag differs from
    // the element's tag, the element is swapped and PM's view desc is
    // patched to it (see _swapMarkElement). Flushed from a microtask,
    // so callers can schedule freely within update cycles.
    // Deterministically drain _newlySubscribedMarks on the next frame.
    // The MutationObserver is a trigger heuristic:
    // _checkNewlySubscribedMarks' fallback loop already finalizes any
    // mark whose element is attached but whose insertion produced no
    // matching mutation record — but nothing re-invokes it if the
    // observer stays silent. Firefox, on editor→viewer→editor, delivers
    // no (matching) records for the freshly mounted view until focus,
    // leaving marks unstyled until a click; Chromium delivers them.
    // This sweep makes finalization independent of that timing.
    // (requestAnimationFrame falls back to a macrotask where it is
    // unavailable — jsdom, workers.)
    _scheduleNewMarksSweep() {
        if (this._newMarksSweepScheduled) return;
        this._newMarksSweepScheduled = true;
        const schedule =
            typeof requestAnimationFrame === "function"
                ? requestAnimationFrame
                : (fn) => setTimeout(fn, 0);
        schedule(() => {
            this._newMarksSweepScheduled = false;
            if (this._destroyed) return;
            if (this._newlySubscribedMarks.size === 0) return;
            this._checkNewlySubscribedMarks([]);
        });
    }

    _scheduleMarkTagCorrectionFlush() {
        if (this._markTagCorrectionFlushScheduled) return;
        this._markTagCorrectionFlushScheduled = true;
        queueMicrotask(() => {
            this._markTagCorrectionFlushScheduled = false;
            if (this._destroyed) return;
            this._flushMarkTagCorrections();
        });
    }

    _flushMarkTagCorrections() {
        const proseMirrorComponent = this.widgetBus.getWidgetById(
            "proseMirror",
            null,
        );
        if (
            proseMirrorComponent === null ||
            proseMirrorComponent.view.isDestroyed
        )
            return;
        const view = proseMirrorComponent.view;
        // stop() defers the flush (setTimeout) when mutation records are
        // pending; by then swapped-out elements are detached and the
        // deferred flush crashes in localPosFromDOM. Flush first, while
        // everything is still connected (and ignoreMutation still matches
        // the styler's attribute writes), so stop() has nothing to defer.
        view.domObserver.flush();
        // The swaps are self-inflicted DOM changes; PM must not try to
        // re-read the document from them (PM uses stop/start the same
        // way internally). _updateDOM stops the domObserver for the whole
        // loop; nested _updateDOM calls (unsubscribeMark, _finalizeMark-
        // Subscription) pass through via the _updateDOMContext guard, so
        // the observer is not re-connected mid-swap (which queued records
        // targeting detached elements and crashed the deferred flush).
        this._updateDOM(() => {
            // snapshot: swaps migrate subscriptions within the map
            for (const [domElement, { mark, parentSubscription }] of Array.from(
                this._styleSubscribers,
            )) {
                if (mark.type.name !== "generic-style") continue;
                if (!domElement.isConnected) continue;
                const tag =
                    this._resolveIntentTag(
                        parentSubscription.containingTypeSpecProperties,
                        mark,
                    ) || "span";
                if (tag === domElement.tagName.toLowerCase()) continue;
                this._swapMarkElement(view, domElement, mark, tag);
            }
        });
    }

    _findViewDescByDOM(viewDesc, dom) {
        if (viewDesc.dom === dom) return viewDesc;
        for (const child of viewDesc.children) {
            const found = this._findViewDescByDOM(child, dom);
            if (found !== null) return found;
        }
        return null;
    }

    _swapMarkElement(view, domElement, mark, tag) {
        const desc = this._findViewDescByDOM(view.docView, domElement),
            // desc.spec is the ProsemirrorMarkView (has _stylerDOM)
            markView = desc === null ? null : desc.spec;
        if (markView === null || !("_stylerDOM" in markView)) return;
        const newElement = this.widgetBus.domTool.createElement(tag, {
            "data-mark-type": mark.type.name,
            "data-style-name": mark.attrs["data-style-name"],
        });
        // preserve collected attributes across the swap
        if (mark.attrs.htmlAttrs)
            _applyHtmlAttrsBag(newElement, mark.attrs.htmlAttrs);
        // Move the content: PM's child view descs (text) reference the
        // moved nodes, which stay valid.
        while (domElement.firstChild)
            newElement.appendChild(domElement.firstChild);
        domElement.parentNode.replaceChild(newElement, domElement);
        // Patch PM's book-keeping and the mark view to the new element,
        // so text edits and destroy keep working on it.
        desc.dom = newElement;
        desc.contentDOM = newElement;
        markView.dom = newElement;
        markView.contentDOM = newElement;
        markView._stylerDOM = newElement;
        // Migrate the style subscription to the new element.
        this.unsubscribeMark(domElement);
        this._finalizeMarkSubscription(newElement, mark);
    }

    _checkNewlySubscribedMarks(mutations_) {
        const mutations = Array.from(mutations_);
        while (mutations.length) {
            if (this._newlySubscribedMarks.size === 0) {
                // NOTE: seems pointless to do:
                //      mutations.push(...this._marksDomObserver.takeRecords());
                // as there are no _newlySubscribedMarks regardless.
                this._marksDomObserver.disconnect();
                break;
            }
            const mutationRecord = mutations.pop();
            // FIXME: the node can also be added as a childNode, or even
            // deeper and we would see here only the upmost added node.
            // It looks like we would still have it here in _newlySubscribedMarks
            // but we would not see it directly as node as it could be any
            // of the children!
            // It could even be quicker to iterate over all nodes in
            // this._newlySubscribedMarks and see if we can identify their
            // parent nodes...!
            for (const node of mutationRecord.addedNodes) {
                if (this._newlySubscribedMarks.has(node)) {
                    const mark = this._newlySubscribedMarks.get(node);
                    if (this._finalizeMarkSubscription(node, mark))
                        this._newlySubscribedMarks.delete(node);
                }
            }
        }
        for (const [node, mark] of Array.from(this._newlySubscribedMarks)) {
            if (this._finalizeMarkSubscription(node, mark))
                this._newlySubscribedMarks.delete(node);
        }
        if (this._newlySubscribedMarks.size === 0)
            this._marksDomObserver.disconnect();
        this._scheduleMarkTagCorrectionFlush();
    }

    _createTypeSpecStylerWrapper(
        typeSpecProperties,
        typeSpecPath,
        domElement,
        structuralElements,
        parentContentsPath,
        node,
        getPos,
    ) {
        const settings = {},
            dependencyMappings = [
                [typeSpecProperties, "properties@"],
                ["/font", "rootFont"],
                ["verboseFontVariationSettings"],
                ["showParameters"],
                // The label widget's activationTest (see _staticWidgets)
                // reads showNodeTypeSpecLabels; it must be a declared
                // dependency so the update-relevance filter keeps this
                // subtree in update/provisioning range when it changes.
                ["showNodeTypeSpecLabels"],
                // unused so far!
                [parentContentsPath.toString(), "parentContent"],
                ["nodeSpecToTypeSpec"],
                // The resolved document model path: the base of the
                // nodeProperties@<documentNodePath> ids the outfitter
                // composes (read via getExternalName("document") — the
                // codebase idiom, no baked-in path assumption).
                ["document"],
                // The resolved spec's own "noStyler" flag gates dynamic
                // styler provisioning (silent nodes render inherit-only).
                [typeSpecPath.append("noStyler").toString(), "noStyler"],
            ];
        const Constructor = UIDocumentNodeOutfitter,
            args = [
                this._zones,
                structuralElements,
                typeSpecPath,
                node,
                this._originTypeSpecPath,
                getPos,
                this._nodeOutfitterOptions,
            ];
        return this._initWrapper(
            this._childrenWidgetBus,
            settings,
            dependencyMappings,
            Constructor,
            ...args,
        );
    }

    _getTypeSpecPropertiesId = getTypeSpecPropertiesIdMethod;

    _subscriptionGetDerrived(domElement) {
        const subscription = this._subscribers.get(domElement);

        // https://prosemirror.net/docs/ref/#model.ResolvedPos
        // https://prosemirror.net/docs/ref/#model.Node.resolve
        // we don't actually need to know the node position, but we
        // care about the TypeSpec of it and possibly of it's parents types
        const view = this.widgetBus.getWidgetById("proseMirror").view,
            { getPos, node } = subscription,
            resolved = view.state.doc.resolve(getPos()),
            // The node's OWN channel resolves on the FULL path of
            // types (viewer parity: UIDocumentElement.
            // _provisionTypeSpecStyler). An entry-less trailing key
            // (figure, blockquote, …) falls back through the
            // registry walk to the ROOT spec — the styler is
            // provisioned and the node styled like in the viewer.
            // Pre-dropping the own key here would hand such nodes
            // to the nearest resolvable ANCESTOR's spec, which for
            // figure-in-sub-section was /sub-section (noStyler): no
            // styler at all, while the viewer styled the same node.
            pathOfTypes = getPathOfTypes(resolved.path, node.type.name),
            typeSpecProperties = this._getTypeSpecPropertiesId(pathOfTypes),
            typeSpecPath = this._getTypeSpecPropertiesId(
                pathOfTypes,
                true /*asPath*/,
            ),
            // approach (a) phase 6 — the MARK channel anchors at the
            // CONTAINING typeSpec: entry-less trailing keys (the
            // subscription's path ends at the node: an inline node
            // for nested marks) are dropped to the nearest resolvable
            // ancestor, instead of falling to the root spec (viewer
            // parity: UIDocumentTextRun provisions its marks from
            // getResolvablePathOfTypes(context.pathOfTypes)).
            containingTypeSpecProperties = this._getTypeSpecPropertiesId(
                getResolvablePathOfTypes(
                    this.getEntry("nodeSpecToTypeSpec"),
                    pathOfTypes,
                ),
            ),
            indexPath = [];
        for (let d = 0; d <= resolved.depth; d++)
            indexPath.push(resolved.index(d));

        const parentContentsPath = Path.fromParts(
            this.widgetBus.getExternalName("document"),
            ...indexPath.map((i) => ["content", i]).flat(),
        ).parent;

        return {
            pathOfTypes,
            typeSpecProperties,
            typeSpecPath,
            containingTypeSpecProperties,
            parentContentsPath,
        };
    }

    subscribe(
        domElement,
        structuralElements,
        node,
        getPos,
        decorations,
        innerDecorations,
    ) {
        const subscription = {
            structuralElements,
            node,
            getPos,
            decorations,
            innerDecorations,
            styles: new Set(),
        };
        this._subscribers.set(domElement, subscription);
        const derrived = this._subscriptionGetDerrived(domElement),
            { typeSpecProperties, typeSpecPath, parentContentsPath } = derrived;
        const widgetWrapper = this._createTypeSpecStylerWrapper(
            typeSpecProperties,
            typeSpecPath,
            domElement,
            structuralElements,
            parentContentsPath,
            node,
            getPos,
        );
        Object.assign(subscription, derrived, { widgetWrapper });
        this._updateDOM(() => this._activateWidget(widgetWrapper));
    }

    // especially when node has changed, e.g. when a node was split by
    // pressing Enter within it's content.
    updateSubscription(domElement, node, decorations, innerDecorations) {
        const subscription = this._subscribers.get(domElement);
        Object.assign(subscription, { node, decorations, innerDecorations });
        const updates = this._updateWidget(domElement, subscription);
        if (updates === null) return;
        const { widgetWrapper } = updates;
        this._destroyWidget(subscription.widgetWrapper);
        this._widgets.splice(
            this._widgets.indexOf(subscription.widgetWrapper),
            1,
        );
        Object.assign(subscription, updates);
        this._updateDOM(() => this._activateWidget(widgetWrapper));
    }

    _activateWidget(widgetWrapper) {
        this._widgets.push(widgetWrapper);
        this._createWidget(widgetWrapper);
        const _compareResult = StateComparison.createInitial(
            this.getEntry("/"),
            widgetWrapper.dependencyMapping,
        );
        this.constructor.updateWidget(
            widgetWrapper,
            _compareResult,
            true,
            true,
        );
    }

    _deactivateWidget(widgetWrapper) {
        this._destroyWidget(widgetWrapper);
        this._widgets.splice(this._widgets.indexOf(widgetWrapper), 1);
    }

    unsubscribe(domElement) {
        const subscription = this._subscribers.get(domElement);
        this._subscribers.delete(domElement);
        this._updateDOM(() =>
            this._deactivateWidget(subscription.widgetWrapper),
        );

        // Edge-Case:
        // When a node-type is changed e.g. from "paragraph-1" to "heading-3",
        // it's interesting that the `subscribe` of heading-3 is called before
        // the unsubscribe of the domElement of the "paragraph-1" node.
        // When paragraph-1 is finally unsubscribed, it's marks are still
        // contained in the element, although, they will get re-used.
        for (const styleDOMElement of subscription.styles) {
            const { mark } = this._styleSubscribers.get(styleDOMElement);
            // clean up
            this.unsubscribeMark(styleDOMElement);
            // re-subscribe
            // This puts the mark into this._newlySubscribedMarks, where
            // it waits for _checkNewlySubscribedMarks via the MutationObserver.
            // However, we don't know yet, if the styleDOMElement is going
            // to be moved to a new node! `unsubscribeMark` is aware of
            // this._newlySubscribedMarks and if this mark actually gets
            // unsubscribed via ProseMirror mirror eventually,
            // this._newlySubscribedMarks will get cleaned up.
            this.subscribeMark(styleDOMElement, mark);
        }
    }

    subscribeMark(domElement, mark) {
        // request a rendering once the view is done...
        // the element, at this point is not in the dom, one way to
        // trigger an initial update would be to create a DOMObserver
        // We need the position in the DOM to find out what the parent
        // type and thus TypeSpec is.
        if (this._newlySubscribedMarks.size === 0) {
            const observerOptions = {
                    childList: true,
                    subtree: true,
                },
                proseMirrorComponent = this.widgetBus.getWidgetById(
                    "proseMirror",
                    null,
                );
            if (proseMirrorComponent === null)
                // This case happens during destroy, when "proseMirror"
                // does already not exist anymore.
                return;
            this._marksDomObserver.observe(
                proseMirrorComponent.element,
                observerOptions,
            );
        }
        this._newlySubscribedMarks.set(domElement, mark);
        // The MutationObserver is the fast path, but it is a trigger
        // heuristic: if it delivers no record matching this element
        // (Firefox re-mount timing: editor→viewer→editor yields none
        // until focus), the mark would wait unstyled indefinitely.
        // Schedule a deterministic drain; the fallback loop in
        // _checkNewlySubscribedMarks finalizes the element once it is
        // attached. A no-op if the observer already drained the map.
        this._scheduleNewMarksSweep();
    }

    unsubscribeMark(domElement) {
        if (this._newlySubscribedMarks.has(domElement)) {
            this._newlySubscribedMarks.delete(domElement);
            if (this._newlySubscribedMarks.size === 0) {
                // const mutations = this._marksDomObserver.takeRecords();
                this._marksDomObserver.disconnect();
                // if (mutations.length > 0)
                //    this._checkNewlySubscribedMarks(mutations);
            }
        }
        if (!this._styleSubscribers.has(domElement)) return;
        const subscription = this._styleSubscribers.get(domElement);
        this._unregisterStyleSubscription(domElement);
        this._updateDOM(() =>
            this._deactivateWidget(subscription.widgetWrapper),
        );
    }

    initialUpdate() {
        /*nothing to do*/
        /* All widgets are added later in the lifecycle of this compoment.*/
    }

    _updateWidget(domElement, subscription) {
        const derrived = this._subscriptionGetDerrived(domElement);
        let requireUpdate = false;

        // OK so here;s an inline comparison of those items in derrived
        // not sure if we require this eventually
        EVALUATION: for (const [key, value] of Object.entries(derrived)) {
            const cached = subscription[key];
            if (key === "pathOfTypes") {
                // compare arrays
                if (value.length !== cached.length) {
                    requireUpdate = true;
                    break EVALUATION;
                }
                for (let i = 0, l = value.length; i < l; i++) {
                    if (value[i] !== cached[i]) {
                        requireUpdate = true;
                        break EVALUATION;
                    }
                }
            }
            // typeSpecProperties
            else if (typeof value === "string") {
                if (value !== cached) {
                    requireUpdate = true;
                    break EVALUATION;
                }
            }
            // typeSpecPath, parentContentsPath
            else if (value instanceof Path) {
                if (!value.equals(cached)) {
                    requireUpdate = true;
                    break EVALUATION;
                }
            } else
                throw new Error(
                    `TYPE ERROR don't know how to compare ${key} of subscription`,
                );
        }

        if (
            !requireUpdate &&
            subscription.widgetWrapper?.widget.pmNode === subscription.node
        )
            // if parentContentsPath changed, so far, it would be a great
            // reason to rebuild this
            // did not change
            return null;

        const { typeSpecProperties, typeSpecPath, parentContentsPath } =
            derrived;

        // BUILD NEW REPLACEMEMT
        const widgetWrapper = this._createTypeSpecStylerWrapper(
            typeSpecProperties,
            typeSpecPath,
            domElement,
            subscription.structuralElements,
            parentContentsPath, // has potential to change, would be better if not
            subscription.node, // <= will change!
            subscription.getPos, // <= will never change!
        );
        return Object.assign({ widgetWrapper }, derrived);
    }

    _provisionWidgets(compareResult) {
        const requiresFullInitialUpdate = new Set(),
            changedMap = this._getChangedMapFromCompareResult(compareResult);
        if (
            !changedMap.has("nodeSpecToTypeSpec") &&
            !changedMap.has("typeSpec")
        )
            return requiresFullInitialUpdate;

        // Here are some edge-cases we need to cover here:
        // - When a used typeSpec e.g. get's move. here doc/paragraph-2
        //   to docs/paragraph-1/paragraph-2
        // - When a used intentStyleLinks link e.g. "italic" is renamed e.g. to "italicx"
        const requiresUpdate = new Map();
        for (const [domElement, subscription] of this._subscribers) {
            const updates = this._updateWidget(domElement, subscription);
            if (updates === null) continue;
            const { widgetWrapper } = updates;
            this._destroyWidget(subscription.widgetWrapper);
            this._widgets.splice(
                this._widgets.indexOf(subscription.widgetWrapper),
                1,
                widgetWrapper,
            );
            Object.assign(subscription, updates);
            this._createWidget(widgetWrapper);
            requiresFullInitialUpdate.add(widgetWrapper);
            // UPDATE MARKS
            for (const styleDOMElement of Array.from(subscription.styles)) {
                const oldStyleSubscription =
                        this._styleSubscribers.get(styleDOMElement),
                    styleLinkPropertiesId = this._getStyleLinkPropertiesId(
                        subscription.containingTypeSpecProperties,
                        this._getStylePatchLinkForMark(
                            subscription.containingTypeSpecProperties,
                            oldStyleSubscription.mark,
                        ),
                    );
                requiresUpdate.set(styleDOMElement, [
                    subscription,
                    oldStyleSubscription,
                    styleLinkPropertiesId,
                ]);
            }
        }
        // look for required updates in the rest of the this._styleSubscribers
        for (const [styleDOMElement, styleSubscription] of this
            ._styleSubscribers) {
            if (requiresUpdate.has(styleDOMElement)) continue;
            const { parentSubscription, mark } = styleSubscription,
                styleLinkPropertiesId = this._getStyleLinkPropertiesId(
                    parentSubscription.containingTypeSpecProperties,
                    this._getStylePatchLinkForMark(
                        parentSubscription.containingTypeSpecProperties,
                        mark,
                    ),
                );
            if (
                styleLinkPropertiesId ===
                styleSubscription.styleLinkPropertiesId
            )
                continue;
            requiresUpdate.set(styleDOMElement, [
                parentSubscription,
                styleSubscription,
                styleLinkPropertiesId,
            ]);
        }

        for (const [
            styleDOMElement,
            [parentSubscription, oldStyleSubscription, styleLinkPropertiesId],
        ] of requiresUpdate) {
            const styleSubscription = this._createStyleSubscription(
                    styleDOMElement,
                    parentSubscription,
                    oldStyleSubscription.mark,
                    styleLinkPropertiesId,
                ),
                { widgetWrapper } = styleSubscription;
            this._destroyWidget(oldStyleSubscription.widgetWrapper);
            this._widgets.splice(
                this._widgets.indexOf(oldStyleSubscription.widgetWrapper),
                1,
                widgetWrapper,
            );
            this._createWidget(widgetWrapper);
            requiresFullInitialUpdate.add(widgetWrapper);
            // unregister not required, as _registerStyleSubscription will reset all used fields
            // this._unregisterStyleSubscription(styleDOMElement, parentSubscription)
            //              this._styleSubscribers.set(domElement, styleSubscription);
            //              parentSubscription.styles.add(domElement);
            this._registerStyleSubscription(
                styleDOMElement,
                parentSubscription,
                styleSubscription,
            );
        }
        this._scheduleMarkTagCorrectionFlush();
        return requiresFullInitialUpdate;
    }

    /**
     * This method is called updateDOM, but it's mainly intended to be
     * called when the styles get updated due to changes in the TypeSpec.
     * It's a performance optimization, otherwise, ProseMirror would
     * re-initiate all NodeViews when we change the style attributes,
     * which is a lot of overhead and absolutely not needed. by stopping
     * the domObserver, prosemirror is not aware of these changes.
     */
    _viewDomObserver = null;
    _updateDOMContext = false;
    _updateDOM(fn) {
        if (this._viewDomObserver === null)
            this._viewDomObserver =
                this.widgetBus.getWidgetById("proseMirror").view.domObserver;
        if (this._viewDomObserverIsStoppped || this._updateDOMContext)
            return fn();
        this._viewDomObserver.stop();
        this._updateDOMContext = true;
        try {
            return fn();
        } finally {
            this._viewDomObserver.start();
            this._updateDOMContext = false;
        }
    }

    update(...args) {
        this._updateDOM(() => super.update(...args));
    }
}

// The effective (inherited and local) style-link edges of the
// TypeSpec identified by a typeSpecProperties@ id, as a Map of
// key => StylePatchLinkModel. Tombstoned (unlinked) edges are
// excluded by getStyleLinks.
export function getEffectiveStyleLinks(
    widgetBus,
    typeSpecProperties,
    prefix = INTENT_STYLE_LINKS,
) {
    const protocolHandlerImplementation =
        widgetBus.getProtocolHandlerImplementation("typeSpecProperties@", null);
    if (protocolHandlerImplementation === null)
        throw new Error(
            `KEY ERROR ProtocolHandler for identifier "typeSpecProperties@" not found.`,
        );
    if (!protocolHandlerImplementation.hasRegistered(typeSpecProperties))
        return new Map();
    const typeSpecLiveProperties =
        protocolHandlerImplementation.getRegistered(typeSpecProperties);
    return getStyleLinks(
        typeSpecLiveProperties.typeSpecnion.getProperties(),
        prefix,
    );
}

function _addMark(map, mark) {
    if (!map.has(mark.type)) map.set(mark.type, new Set());
    if ("data-style-name" in mark.attrs)
        map.get(mark.type).add(mark.attrs["data-style-name"]);
}
function getActiveNodesAndMarks(editorState) {
    const { from, $from, to, empty } = editorState.selection,
        activeMarks = new Map(),
        activeNodes = new Set(),
        result = [activeNodes, activeMarks],
        addMark = (mark) => _addMark(activeMarks, mark);
    if (empty) {
        (editorState.storedMarks || $from.marks()).forEach(addMark);
        if ($from.parent)
            // Could also use `$to.parent` but it seems to be the same in this case.
            activeNodes.add($from.parent.type);
        return result;
    }
    if (to > from)
        editorState.doc.nodesBetween(from, to, (node) => {
            node.marks.forEach(addMark);
            activeNodes.add(node.type);
        });
    return result;
}

export class UIProseMirrorMenuBlocks extends _BaseComponent {
    constructor(widgetBus, label = null) {
        super(widgetBus);
        this._buttonToBlock = new Map();
        [this.element, this._blocksContainer] = this._initTemplate(label);
    }

    _getTemplate(h, label = null) {
        return (
            <div class="ui_prose_mirror_menu-container ui_prose_mirror_menu-container-blocks">
                {label !== null ? (
                    <span class="typeroof-ui-label">{label}</span>
                ) : (
                    ""
                )}
                <div class="ui_prose_mirror_menu-blocks"></div>
            </div>
        );
    }

    _initTemplate(label = null) {
        const container = this._getTemplate(this._domTool.h, label),
            blocksContainer = container.querySelector(
                ".ui_prose_mirror_menu-blocks",
            );
        this._insertElement(container);
        blocksContainer.addEventListener(
            "pointerdown",
            this._blocksClickHandler.bind(this),
        );
        // send a command
        // command = toggleMark(schema.marks.strong)
        // command(this._editorView.state, this._editorView.dispatch, this._editorView)
        return [container, blocksContainer];
    }

    _getTypeSpecLabel(typeSpec, blockName, typeSpecEdge) {
        const label = typeSpecEdge.get("label").value;
        if (label !== "") return label;

        // fallback...
        const linkParts = Path.fromString(typeSpecEdge.get("link").value).parts,
            path =
                linkParts.length === 0 || linkParts[0] === "children"
                    ? Path.fromParts(...linkParts)
                    : Path.fromParts("children", ...linkParts);
        const linkedTypeSpec = getEntry(typeSpec, path, null),
            typeSpecLabel =
                (linkedTypeSpec !== null &&
                    linkedTypeSpec.get("label").value) ||
                "";
        return typeSpecLabel !== ""
            ? `${typeSpecLabel} [${blockName}]`
            : `[${blockName}]`;
    }

    _blocksClickHandler(event) {
        if (!this._buttonToBlock.has(event.target) || !this._editorView) return;
        event.preventDefault();
        this._editorView.focus(); // important to keep the selection alive
        if (event.target.disabled) return;
        const nodeTypeName = this._buttonToBlock.get(event.target),
            { dispatch, state } = this._editorView,
            nodeType = state.schema.nodes[nodeTypeName];
        setBlockType(nodeType /*, attrs*/)(state, dispatch);
    }

    updateView(view /*, prevState = null*/) {
        // NOTE: when "prevState !== null", I don't think the view changes,
        // however, the menu can check which commands should be active.
        this._editorView = view;
        const state = this._editorView.state;

        const [activeNodes] = getActiveNodesAndMarks(state);
        for (const [button, nodeTypeName] of this._buttonToBlock) {
            const nodeType = state.schema.nodes[nodeTypeName];
            button.classList[activeNodes.has(nodeType) ? "add" : "remove"](
                "active",
            );
        }
    }

    destroyView() {
        // I'm not sure if we need to do anyhing in here, maybe make all
        // all menu-items inactive.
        this._editorView = null;
    }
    update(changedMap) {
        // console.log(`>>>>>>>>>>>>>>>>>>>${this}.update:`, ...changedMap.keys());

        if (
            changedMap.has("nodeSpecToTypeSpec") ||
            changedMap.has("typeSpec")
        ) {
            const nodeSpecToTypeSpec = changedMap.has("nodeSpecToTypeSpec")
                    ? changedMap.get("nodeSpecToTypeSpec")
                    : this.getEntry("nodeSpecToTypeSpec"),
                typeSpec = changedMap.has("typeSpec")
                    ? changedMap.get("typeSpec")
                    : this.getEntry("typeSpec"),
                h = this._domTool.h,
                oldButtons = Array.from(this._buttonToBlock.keys());
            // console.log("nodeSpecToTypeSpec", ...nodeSpecToTypeSpec.keys());
            this._buttonToBlock.clear();
            for (const [blockName, typeSpecLink] of nodeSpecToTypeSpec) {
                // reusing stuff
                const button = oldButtons.length ? (
                    oldButtons.shift()
                ) : (
                    <button type="button">{"initial"}</button>
                );
                const label = this._getTypeSpecLabel(
                    typeSpec,
                    blockName,
                    typeSpecLink,
                );
                button.textContent = label;
                // Would have to be decided in updateView
                // button.disabled = !commonSubSet.has(style);
                this._buttonToBlock.set(button, blockName);
            }
            this._blocksContainer.replaceChildren(
                ...this._buttonToBlock.keys(),
            );
            if (this._editorView)
                // mark butttons as active.
                this.updateView(this._editorView);
        }
    }
}
/**
 * Nesting controls for block structure: "lift" moves the active
 * block(s) out of their parent container; "nest" wraps the selection
 * into a container node. Both are plain ProseMirror commands
 * (prosemirror-commands: lift, wrapIn); their active states are the
 * commands' dry-run results:
 *
 *  - lift is enabled iff lifting the selection is valid (i.e. it is
 *    nested and the grandparent accepts the node type);
 *  - the nest <select> lists all container-capable node types for
 *    which wrapIn succeeds at the current selection; empty list means
 *    no nesting is possible here and the select is disabled.
 *
 * Purely editor-state driven (no model dependencies); updateView is
 * forwarded by UIProseMirrorMenu like for the other menus.
 */
export class UIProseMirrorMenuNesting extends _BaseComponent {
    constructor(widgetBus, label = null) {
        super(widgetBus);
        [this.element, this._liftButton, this._nestButton, this._nestSelect] =
            this._initTemplate(label);
    }

    _getTemplate(h, label = null) {
        const liftButton = (
                <button
                    type="button"
                    class="ui_prose_mirror_menu-lift"
                    title="Lift out of container"
                >
                    {createLabelAndIcon("Lift", "pip_exit")}
                </button>
            ),
            nestButton = (
                <button type="button" class="ui_prose_mirror_menu-nest-button">
                    {createLabelAndIcon("Wrap", "pip")}
                </button>
            ),
            nestSelect = (
                <select class="ui_prose_mirror_menu-nest-select"></select>
            ),
            container = (
                <div class="ui_prose_mirror_menu-container ui_prose_mirror_menu-container-nesting">
                    {label !== null ? (
                        <span class="typeroof-ui-label">{label}</span>
                    ) : (
                        ""
                    )}
                    <div
                        class="ui_prose_mirror_menu-nest"
                        title="Nest into container"
                    >
                        {nestButton}
                        {nestSelect}
                    </div>
                    {liftButton}
                </div>
            );
        return [container, liftButton, nestButton, nestSelect];
    }

    _initTemplate(label = null) {
        const [container, liftButton, nestButton, nestSelect] =
            this._getTemplate(this._domTool.h, label);
        this._insertElement(container);
        liftButton.addEventListener(
            "pointerdown",
            this._liftClickHandler.bind(this),
        );
        nestButton.addEventListener(
            "pointerdown",
            this._nestClickHandler.bind(this),
        );
        return [container, liftButton, nestButton, nestSelect];
    }

    _liftClickHandler(event) {
        if (!this._editorView) return;
        event.preventDefault();
        this._editorView.focus(); // important to keep the selection alive
        if (this._liftButton.disabled) return;
        const { dispatch, state } = this._editorView;
        lift(state, dispatch);
    }

    _nestClickHandler(/*event*/) {
        if (!this._editorView) return;
        event.preventDefault();
        this._editorView.focus(); // important to keep the selection alive
        if (this._nestButton.disabled) return;
        const nodeTypeName = this._nestSelect.value;
        if (nodeTypeName === "") return;
        const { dispatch, state } = this._editorView,
            nodeType = state.schema.nodes[nodeTypeName];
        wrapIn(nodeType)(state, dispatch);
    }

    _getNestCandidates(state) {
        const candidates = [];
        for (const [name, nodeType] of Object.entries(state.schema.nodes)) {
            // container-capable: not the doc, not inline, has content
            if (name === "doc" || nodeType.isInline || !nodeType.spec.content)
                continue;
            // Authoritative check: the command itself (dry-run) decides,
            // content-expression edge cases included.
            if (wrapIn(nodeType)(state)) candidates.push(name);
        }
        return candidates;
    }

    updateView(view /*, prevState = null*/) {
        this._editorView = view;
        const { state } = view,
            h = this._domTool.h,
            candidates = this._getNestCandidates(state);
        this._liftButton.disabled = !lift(state);
        const oldValue = this._nestSelect.value;
        this._nestSelect.replaceChildren(
            ...candidates.map((name) => <option value={name}>{name}</option>),
        );
        if (candidates.includes(oldValue)) this._nestSelect.value = oldValue;
        this._nestSelect.disabled = candidates.length === 0;
        this._nestButton.disabled = candidates.length === 0;
    }

    destroyView() {
        this._editorView = null;
        this._liftButton.disabled = true;
        this._nestSelect.disabled = true;
        this._nestButton.disabled = true;
    }
}

export class UIProseMirrorMenuStyles extends _BaseComponent {
    constructor(
        widgetBus,
        originTypeSpecPath,
        label = null,
        showClearStylesButton = true,
    ) {
        super(widgetBus);
        this._originTypeSpecPath = originTypeSpecPath;
        this._buttonToStyle = new Map();
        [this.element, this._stylesContainer] = this._initTemplate(label);
        this._clearStylesButton = showClearStylesButton
            ? this._createClearStylesButton()
            : null;
    }

    _createClearStylesButton() {
        const h = this._domTool.h,
            button = (
                <button
                    type="button"
                    class="ui_prose_mirror_menu-clear_styles"
                    title="Remove styles"
                >
                    {createIcon("format_clear")}
                </button>
            );
        button.disabled = true;
        return button;
    }

    _getTemplate(h, label = null) {
        return (
            <div class="ui_prose_mirror_menu-container ui_prose_mirror_menu-container-styles">
                {label !== null ? (
                    <span class="typeroof-ui-label">{label}</span>
                ) : (
                    ""
                )}
                <div class="ui_prose_mirror_menu-styles"></div>
            </div>
        );
    }

    _initTemplate(label = null) {
        const container = this._getTemplate(this._domTool.h, label),
            stylesContainer = container.querySelector(
                ".ui_prose_mirror_menu-styles",
            );
        this._insertElement(container);
        stylesContainer.addEventListener(
            "pointerdown",
            this._stylesClickHandler.bind(this),
        );
        // send a command
        // command = toggleMark(schema.marks.strong)
        // command(this._editorView.state, this._editorView.dispatch, this._editorView)
        return [container, stylesContainer];
    }

    _stylesClickHandler(event) {
        const targetButton = event.target.closest("button");
        // if(!targetButton) we did not actually click a button but mahybe stylesContainer directly
        if (!targetButton || !this._editorView) return;
        if (targetButton === this._clearStylesButton) {
            event.preventDefault();
            this._editorView.focus(); // important to keep the selection alive
            if (targetButton.disabled) return;
            const { dispatch, state } = this._editorView,
                markType = state.schema.marks["generic-style"];
            removeMark(markType)(state, dispatch);
            return;
        }
        if (!this._buttonToStyle.has(targetButton)) return;

        event.preventDefault();
        this._editorView.focus(); // important to keep the selection alive
        if (targetButton.disabled) return;
        const styleName = this._buttonToStyle.get(targetButton),
            { dispatch, state } = this._editorView,
            markType = state.schema.marks["generic-style"];
        toggleMark(
            markType,
            { "data-style-name": styleName },
            {
                /// Controls whether, when part of the selected range has the mark
                /// already and part doesn't, the mark is removed (`true`, the
                /// default) or added (`false`).
                // removeWhenPresent?: boolean
                /// When set to false, this will prevent the command from acting on
                /// the content of inline nodes marked as
                /// [atoms](#model.NodeSpec.atom) that are completely covered by a
                /// selection range.
                // enterInlineAtoms?: boolean
                /// By default, this command doesn't apply to leading and trailing
                /// whitespace in the selection. Set this to `true` to change that.
                // includeWhitespace?: boolean
            },
        )(state, dispatch);
    }

    _getTypeSpecPropertiesId = getTypeSpecPropertiesIdMethod;
    _getTypeSpecs = getTypeSpecsMethod;

    // This is very specific, but it's easy to e.g. override in a subclass.
    _setButtonContent(button, styleName) {
        if (!this.__styleIconsMap) {
            // just a little local cache
            this.__styleIconsMap = new Map(
                ["bold", "italic", "bold italic"].map((style) => [
                    style,
                    style
                        .split(" ")
                        .map((name) => createIcon(`format_${name}`)),
                ]),
            );
        }
        if (this.__styleIconsMap.has(styleName)) {
            const contents = this.__styleIconsMap.get(styleName);
            this._domTool.clear(button);
            this._domTool.appendChildren(button, contents);
        } else button.textContent = styleName;
    }

    updateView(view /*, prevState = null*/) {
        // NOTE: when "prevState !== null", I don't think the view changes,
        // however, the menu can check which commands should be active.
        this._editorView = view;
        const state = this._editorView.state,
            // when prevState is null this call comes from the constructor
            // otherwise it comes from the update method.

            // => set { typeSpecs }
            typeSpecs = this._getTypeSpecs(state),
            setsOfStyles = new Map(),
            // display these
            allStylesSuperSet = new Set(),
            // allow these
            commonSubSet = new Set();

        for (const [typeSpec, path] of typeSpecs) {
            // The effective (inherited and local) intent style-links of
            // the TypeSpec; tombstoned edges are excluded by getStyleLinks,
            // NULL-styles are included and selectable.
            const intentStyleLinks = getEffectiveStyleLinks(
                this.widgetBus,
                `typeSpecProperties@${path}`,
                INTENT_STYLE_LINKS,
            );
            // OK so these keys are the options that we are going to present

            setsOfStyles.set(typeSpec, new Set(intentStyleLinks.keys()));
            for (const style of intentStyleLinks.keys())
                allStylesSuperSet.add(style);
        }
        for (const style of allStylesSuperSet) {
            if (
                setsOfStyles.values().every((stylesSet) => stylesSet.has(style))
            )
                commonSubSet.add(style);
        }

        // Hmm, things a menu item to activate/deactivate a mark could
        // show:
        //      bold: the mark is active at the current position/selection
        //              -> click again should turn it off
        //
        //      active: can the mark be applied at the current position
        //              -> it's interesting we could either apply it only
        //                 where it is available OR everywhere and mark when a definition is missing
        //                 -> second could be a ctr+click
        //                 -> consequently ctrl would make those inactive marks active
        //                 -> bold marks would be always active, as turning the
        //                    mark off should be possible AND only happen where it
        //                    active. Then, maybe it would become not-bold and inactive
        //      visible: it seems like marks that are defined somewhere, but are not
        //               in the current context, should not be displayed at all

        // FIXME: we should define an order and keep it stable...
        // i.e. intentStyleLinks has an inherent order but before, the typeSpecs
        // could have, i.e. in order of appearance, maybe depth-first, but
        // it's not readily accessible for us.

        const [, activeMarks] = getActiveNodesAndMarks(state),
            genericStyleMark = state.schema.marks["generic-style"],
            activeStyles = activeMarks.get(genericStyleMark) || new Set(),
            h = this._domTool.h,
            oldButtons = Array.from(this._buttonToStyle.keys());
        this._buttonToStyle.clear();
        for (const styleName of Array.from(allStylesSuperSet)) {
            // reusing stuff
            const button = oldButtons.length ? (
                oldButtons.pop()
            ) : (
                <button type="button">{"initial"}</button>
            );
            this._setButtonContent(button, styleName);
            button.disabled = !commonSubSet.has(styleName);
            button.classList[activeStyles.has(styleName) ? "add" : "remove"](
                "active",
            );
            this._buttonToStyle.set(button, styleName);
        }
        const children = Array.from(this._buttonToStyle.keys());
        if (this._clearStylesButton !== null) {
            this._clearStylesButton.disabled = activeStyles.size === 0;
            children.push(this._clearStylesButton);
        }
        this._stylesContainer.replaceChildren(...children);
    }

    destroyView() {
        // I'm not sure if we need to do anyhing in here, maybe make all
        // all menu-items inactive.
        this._editorView = null;
        // console.log(`${this}.destroyView view`);
    }

    update(changedMap) {
        if (
            (changedMap.has("typeSpec") ||
                changedMap.has("nodeSpecToTypeSpec")) &&
            this._editorView
        ) {
            // Especially the order of styles could be different, this reorders:
            // it's however interesting, that the typeSpec are not read from
            // here, maybe we should use another update mechanism via
            // this._editorView.state!
            this.updateView(this._editorView);
        }
    }
}

/**
 * As we use IDs to identify "the menu" (ID_MAP.menu) and there can
 * be only a single widget per ID, this acts as a publisher to multiple
 * menu widgets. A pattern that may be worth to repeat.
 */
export function _IDPublisherMixin(Base) {
    return class extends Base {
        static ID_MAP = Object.freeze({});

        _forward(apiMethod, ...args) {
            if (this._cachedForwards !== null) {
                // This attempts to fix a life cycle issue, the initial call to updateView
                // is missed because we don't have created these widgets created yet!
                this._cachedForwards.push([apiMethod, ...args]);
                return;
            }
            for (const id of Object.values(this.constructor.ID_MAP)) {
                const widget = this.getWidgetById(id, null);
                if (widget !== null) widget[apiMethod](...args);
            }
        }

        _update(...args) {
            const result = super._update(...args);
            if (this._cachedForwards !== null) {
                const cachedForwards = this._cachedForwards;
                this._cachedForwards = null;
                for (const args of cachedForwards) this._forward(...args);
            }
            return result;
        }
    };
}

export class UIProseMirrorMenu extends _IDPublisherMixin(
    _BaseContainerComponent,
) {
    static ID_MAP = Object.freeze({
        menuStyles: "proseMirrorMenuStyles",
        menuBlocks: "proseMirrorMenuBlocks",
        menuNesting: "proseMirrorMenuNesting",
        menuOG: "proseMirrorMenuOG",
    });
    constructor(widgetBus, zones, originTypeSpecPath, menuSettings) {
        const widgets = [
            [
                { ...menuSettings, id: new.target.ID_MAP.menuBlocks },
                ["typeSpec", "nodeSpecToTypeSpec"],
                UIProseMirrorMenuBlocks,
                "Elements:",
            ],
            [
                { ...menuSettings, id: new.target.ID_MAP.menuNesting },
                [], // no model dependencies — purely editor-state driven
                UIProseMirrorMenuNesting,
                "Element Nesting:",
            ],
            [
                { ...menuSettings, id: new.target.ID_MAP.menuStyles },
                ["typeSpec", "nodeSpecToTypeSpec"],
                UIProseMirrorMenuStyles,
                originTypeSpecPath,
                "Styles:",
            ],
        ];
        super(widgetBus, zones, widgets);
        this._cachedForwards = [];
    }
    // The actually forwarded API calls
    updateView(...args) {
        this._forward("updateView", ...args);
    }
    destroyView(...args) {
        this._forward("destroyView", ...args);
    }
}

export class UIBoldItalicMenu extends _BaseComponent {
    constructor(widgetBus, originTypeSpecPath) {
        super(widgetBus);
        this._originTypeSpecPath = originTypeSpecPath;
        this._styleToButton = new Map();
        [this.element] = this._initTemplate();
    }

    _getTemplate(h) {
        return (
            <div class="ui_prose_mirror_menu-simple">
                <button type="button" data-style="bold">
                    <span class="material-symbols-outlined">format_bold</span>
                </button>
                <button type="button" data-style="italic">
                    <span class="material-symbols-outlined">format_italic</span>
                </button>
            </div>
        );
    }

    _initTemplate() {
        const container = this._getTemplate(this._domTool.h),
            boldButton = container.querySelector("[data-style=bold]"),
            italicButton = container.querySelector("[data-style=italic]");
        this._insertElement(container);
        this._styleToButton.set("bold", boldButton);
        this._styleToButton.set("italic", italicButton);
        container.addEventListener(
            "pointerdown",
            this._stylesClickHandler.bind(this),
        );
        return [container];
    }

    _stylesClickHandler(event) {
        event.preventDefault();
        const button = event.target.closest("button");
        if (!button) return;
        const styleName = button.getAttribute("data-style");
        if (!this._styleToButton.has(styleName) || !this._editorView) return;
        if (button.disabled) return;

        const { dispatch, state } = this._editorView,
            markType = state.schema.marks["generic-style"],
            [, activeMarks] = getActiveNodesAndMarks(state),
            genericStyleMark = state.schema.marks["generic-style"],
            activeStyles = activeMarks.get(genericStyleMark) || [],
            activeStylesSeparated = Array.from(activeStyles).flatMap((s) =>
                s.split(" "),
            );
        let newStyleName = activeStylesSeparated.includes(styleName)
            ? activeStylesSeparated.filter((s) => s !== styleName).join(" ")
            : activeStylesSeparated.concat(styleName).toSorted().join(" ");

        // newStyleName must not be "" (the empty string). The result of
        // no mark is achieved by removing the active mark, and that is the
        // job of `toggleMark`. In the case of an "" newStyleName should
        // just be styleName and toggleMark will remove it.
        if (newStyleName === "") newStyleName = styleName;

        toggleMark(
            markType,
            { "data-style-name": newStyleName },
            {},
        )(state, dispatch);
    }

    _getTypeSpecPropertiesId = getTypeSpecPropertiesIdMethod;
    _getTypeSpecs = getTypeSpecsMethod;

    updateView(view) {
        if (!view) return;

        this._editorView = view;
        const state = this._editorView.state,
            typeSpecs = this._getTypeSpecs(state),
            setsOfStyles = new Map(),
            allStylesSuperSet = new Set(["bold", "italic", "bold italic"]),
            commonSubSet = new Set();

        for (const [typeSpec, path] of typeSpecs) {
            // The effective (inherited and local) intent style-links of
            // the TypeSpec; tombstoned edges are excluded by getStyleLinks,
            // NULL-styles are included and selectable.
            const intentStyleLinks = getEffectiveStyleLinks(
                this.widgetBus,
                `typeSpecProperties@${path}`,
                INTENT_STYLE_LINKS,
            );
            setsOfStyles.set(typeSpec, new Set(intentStyleLinks.keys()));
        }

        for (const style of allStylesSuperSet) {
            if (
                setsOfStyles.values().every((stylesSet) => stylesSet.has(style))
            ) {
                commonSubSet.add(style);
            }
        }

        const [, activeMarks] = getActiveNodesAndMarks(state),
            genericStyleMark = state.schema.marks["generic-style"],
            activeStyles = activeMarks.get(genericStyleMark) || [],
            activeStylesSeparated = new Set(
                Array.from(activeStyles).flatMap((s) => s.split(" ")),
            );
        for (const styleName of allStylesSuperSet) {
            const button = this._styleToButton.get(styleName);
            if (!button) continue;

            button.disabled = !commonSubSet.has(styleName);
            button.classList[
                activeStylesSeparated.has(styleName) ? "add" : "remove"
            ]("active");
        }
    }

    destroyView() {
        this._editorView = null;
    }

    update(changedMap) {
        if (
            changedMap.has("typeSpec") ||
            changedMap.has("nodeSpecToTypeSpec")
        ) {
            this.updateView(this._editorView);
        }
    }
}
