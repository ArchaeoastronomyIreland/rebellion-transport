# Irish Rebel Transportation Records

Standalone local research app for Irish 1798-era rebel transportation records.

Open:

`http://localhost/rebellion-transport/`

## Rebuild Data

```powershell
cd c:\wamp64\www\rebellion-transport
node tools/import-data.js
```

The importer caches sources in `sources/` and writes:

- `data/records.json`
- `data/records.csv`
- `data/summary.json`

## Sources

- National Archives of Ireland, Ireland-Australia Transportation Records.
- Peter Mayberry, Irish Rebels to Australia / Irish Convicts to NSW.
- State Records NSW convict indents index CSV mirror.

## Notes

The automated filter intentionally includes broad political/rebellion candidates:
`SPP`, `rebellion`, `United Irishman`, `United Irishmen`, `treason`, `sedition`, `Defender`, `unlawful oath`, and related terms.

Australian matches are provisional and confidence-scored. They should be checked against the original records before citation.
