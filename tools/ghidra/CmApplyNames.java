// Apply names from a TSV: address <tab> namespace <tab> name [<tab> kind [<tab> user]].
//
// kind is "function" (default) or "label" (a primary label on data, e.g. a
// vftable). A fifth column "user" records the name as USER_DEFINED, for names
// worked out by hand, so later automatic passes leave them alone.
//
// The namespace may be empty (global) or a path like "OUTER::INNER"; missing
// namespaces are created. A function is created at the entry if none exists.
// By default only functions that still have a default name (FUN_...) or
// an analysis-assigned name are changed, so names typed by hand (USER_DEFINED)
// survive a re-run. Pass "force" to overwrite those as well.
//
// Use it for RTTI names (msvc_rtti.py names.tsv) and for names found by hand
// (keep those in tools/ghidra/names/*.tsv).
//
// Args: <names.tsv> [force]
//@category CM0304
import ghidra.app.script.GhidraScript;
import ghidra.app.util.NamespaceUtils;
import ghidra.program.model.address.Address;
import ghidra.program.model.listing.Function;
import ghidra.program.model.symbol.Namespace;
import ghidra.program.model.symbol.SourceType;
import ghidra.program.model.symbol.Symbol;

import java.io.BufferedReader;
import java.io.FileReader;

public class CmApplyNames extends GhidraScript {
    @Override
    public void run() throws Exception {
        String[] args = getScriptArgs();
        boolean force = args.length > 1 && args[1].equals("force");
        int named = 0, kept = 0, missing = 0;
        try (BufferedReader r = new BufferedReader(new FileReader(args[0]))) {
            String line = r.readLine(); // header
            while ((line = r.readLine()) != null) {
                if (line.isBlank() || line.startsWith("#")) continue;
                String[] f = line.split("\t", -1);
                Address a = toAddr(Long.parseLong(f[0], 16));
                Namespace ns0 = f[1].isEmpty() ? currentProgram.getGlobalNamespace()
                        : NamespaceUtils.createNamespaceHierarchy(f[1], null, currentProgram, SourceType.ANALYSIS);
                SourceType how = f.length > 4 && f[4].equals("user") ? SourceType.USER_DEFINED : SourceType.ANALYSIS;
                if (f.length > 3 && f[3].equals("label")) {
                    Symbol s = currentProgram.getSymbolTable().createLabel(a, f[2], ns0, how);
                    s.setPrimary();
                    named++;
                    continue;
                }
                Function fn = getFunctionAt(a);
                if (fn == null) fn = createFunction(a, null);
                if (fn == null) { missing++; continue; }
                SourceType src = fn.getSymbol().getSource();
                if (!force && src == SourceType.USER_DEFINED) { kept++; continue; }
                if (!force && src == SourceType.IMPORTED) { kept++; continue; }
                fn.setParentNamespace(ns0);
                fn.setName(f[2], how);
                named++;
            }
        }
        println(String.format("named %d, kept %d, no function %d", named, kept, missing));
    }
}
