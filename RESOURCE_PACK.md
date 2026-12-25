# Optional local resource pack

The public source repository contains no resource pack. An advanced local build may use a JSON object supplied by a user who is authorized to use its contents. Put it at private/resources.json and do not commit it. The build script does not download assets.

The documented top-level keys are optional:

| Key | Format |
| --- | --- |
| catalogue | Object keyed by decimal character number. Each value is [name, type, rarity, evolutionRoot]; name, rarity and evolutionRoot are strings; type is a string or null for a variable/multi-type form. |
| evolutionGraph | Object keyed by decimal character number with arrays of direct evolution target numbers, as strings. |
| indexPortraits | Array of [number, base64RGBSignature, portraitKey]. A signature is 216 bytes, representing a 9 by 8 block grid of RGB averages. |
| atlas | Object {pics, sheets}. pics maps portrait keys to 1-based positions in 10-by-10 sprite sheets. sheets holds locally permitted WebP data URLs. |
| levelModel | Optional local OCR template data with prefix and banks (large, small, max). prefix contains two base64 grayscale templates (23 by 14); each bank contains [label, base64Template] records. Large templates are 16 by 21, small digits 11 by 15, and MAX templates 34 by 15. |
| favoriteModel | Optional local classifier object with 192 numeric weights and numeric bias. |
| revision | Optional string describing the local resource revision. |

For a safe, invented minimal example of the shape, without artwork or recognition models:

~~~json
{
  "catalogue": {
    "900001": ["Sample unit", "STR", "4", "900001"],
    "900002": ["Sample evolved unit", "STR", "5", "900001"]
  },
  "evolutionGraph": {"900001": ["900002"]}
}
~~~

A pack with only metadata enables catalog relationships but does not enable portrait identification or OCR. Without metadata, the public build only uses explicitly entered identical numbers for verified duplicate suggestions; visual similarity remains a review signal, not proof.

To compile with a local resource object:

~~~sh
python scripts/build.py --resources private/resources.json
~~~

The build only parses JSON. It does not execute content from a resource file, fetch a GitHub catalog, or access the game. Locally compiled resource files can include protected material: do not upload or share a private pack or build unless you have the necessary permission.

The optional scripts/prepare_local_pack.py helper separates documented JSON literals from an already-held legacy standalone Grand Large HTML. This is format conversion of local material, not acquisition of game assets or a copyright license. It deliberately does not copy an inventory, backups, or personal preservation rules.
