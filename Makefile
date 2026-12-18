UUID := conch@local
EXTENSION_DIR := $(HOME)/.local/share/gnome-shell/extensions/$(UUID)

.PHONY: all schemas install uninstall enable disable nested-shell

all: schemas

schemas:
	glib-compile-schemas extension/schemas

install: schemas
	mkdir -p $(HOME)/.local/share/gnome-shell/extensions
	ln -sfn $(CURDIR)/extension $(EXTENSION_DIR)
	@echo "Installed (symlinked) to $(EXTENSION_DIR)"
	@echo "Restart the shell (or log out and back in) on Wayland, then: make enable"

uninstall:
	rm -f $(EXTENSION_DIR)

enable:
	gnome-extensions enable $(UUID)

disable:
	gnome-extensions disable $(UUID)

nested-shell:
	dbus-run-session -- gnome-shell --nested --wayland
