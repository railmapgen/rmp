import { fireEvent, screen } from '@testing-library/react';
import { MonoColour } from '@railmapgen/rmg-palette-resources';
import { MultiDirectedGraph } from 'graphology';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CityCode, EdgeAttributes, GraphAttributes, NodeAttributes, Theme } from '../../constants/constants';
import { defaultMasterTransform } from '../../constants/master';
import { MiscNodeType } from '../../constants/nodes';
import { createStore } from '../../redux';
import { render } from '../../test-utils';

vi.mock('@chakra-ui/react', () => ({
    AlertDialog: ({ isOpen, children }: React.PropsWithChildren<{ isOpen: boolean }>) =>
        isOpen ? <div data-testid="delete-dialog">{children}</div> : null,
    AlertDialogBody: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    AlertDialogContent: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    AlertDialogFooter: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    AlertDialogHeader: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    AlertDialogOverlay: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    Button: ({ children, onClick, isDisabled }: any) => (
        <button onClick={onClick} disabled={isDisabled}>
            {children}
        </button>
    ),
    Flex: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    IconButton: ({ onClick, 'aria-label': ariaLabel, isDisabled }: any) => (
        <button aria-label={ariaLabel} onClick={onClick} disabled={isDisabled} />
    ),
    Modal: ({ isOpen, children }: React.PropsWithChildren<{ isOpen: boolean }>) =>
        isOpen ? <div>{children}</div> : null,
    ModalBody: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    ModalCloseButton: () => <button />,
    ModalContent: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    ModalFooter: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    ModalHeader: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    ModalOverlay: () => null,
    Tooltip: ({ children }: React.PropsWithChildren) => <>{children}</>,
}));

vi.mock('@railmapgen/rmg-components', () => ({
    RmgFields: ({ fields }: { fields: any[] }) => (
        <div>
            {fields
                .filter(f => !f.hidden)
                .map((field, index) => {
                    if (field.type === 'input') {
                        return (
                            <input
                                key={index}
                                aria-label={field.label}
                                value={field.value ?? ''}
                                onChange={e => field.onChange?.(e.target.value)}
                            />
                        );
                    }
                    if (field.type === 'output') {
                        return (
                            <span key={index} data-testid={`output-${field.label}`}>
                                {field.value}
                            </span>
                        );
                    }
                    return <span key={index}>{field.component}</span>;
                })}
        </div>
    ),
    RmgLineBadge: ({ name }: { name: string }) => <span>{name}</span>,
}));

let mockImportOnSubmit: ((param: any) => void) | undefined;

vi.mock('./master-import', () => ({
    MasterImport: ({
        isOpen,
        onClose,
        onSubmit,
    }: {
        isOpen: boolean;
        onClose: () => void;
        onSubmit: (param: any) => void;
    }) => {
        mockImportOnSubmit = param => {
            onSubmit(param);
            onClose();
        };
        return isOpen ? (
            <div data-testid="manager-master-import">
                <button
                    onClick={() =>
                        mockImportOnSubmit?.({
                            randomId: 'new_id',
                            label: 'New Style',
                            version: 4,
                            transform: defaultMasterTransform,
                            nodeType: 'MiscNode',
                            svgs: [],
                            components: [],
                        })
                    }
                >
                    trigger-mock-import
                </button>
            </div>
        ) : null;
    },
}));

const redTheme: Theme = [CityCode.Shanghai, 'sh1', '#E4002B', MonoColour.white];
const blueTheme: Theme = [CityCode.Shanghai, 'sh2', '#97D700', MonoColour.black];

describe('MasterManager', () => {
    beforeEach(() => {
        mockImportOnSubmit = undefined;
    });

    it('preserves each node distinct color and component values when renaming label (#1252/#1523)', async () => {
        const graph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();
        graph.addNode('misc_node_1', {
            x: 0,
            y: 0,
            zIndex: 0,
            visible: true,
            type: MiscNodeType.Master,
            [MiscNodeType.Master]: {
                randomId: 'tpl_a',
                label: 'Old Label',
                labelColorBg: '#112233',
                labelColorFg: MonoColour.white,
                version: 4,
                transform: { ...defaultMasterTransform },
                nodeType: 'MiscNode',
                svgs: [],
                components: [{ id: 'c1', label: 'c1', type: 'color', defaultValue: redTheme, value: redTheme }],
            },
        });
        graph.addNode('misc_node_2', {
            x: 100,
            y: 0,
            zIndex: 0,
            visible: true,
            type: MiscNodeType.Master,
            [MiscNodeType.Master]: {
                randomId: 'tpl_a',
                label: 'Old Label',
                labelColorBg: '#112233',
                labelColorFg: MonoColour.white,
                version: 4,
                transform: { translateX: 10, translateY: 0, scale: 1, rotate: 45 },
                nodeType: 'MiscNode',
                svgs: [],
                components: [{ id: 'c1', label: 'c1', type: 'color', defaultValue: redTheme, value: blueTheme }],
            },
        });
        window.graph = graph;

        const store = createStore();
        const { MasterManager } = await import('./master-manager');
        render(<MasterManager isOpen={true} onClose={vi.fn()} />, { store });

        expect(screen.getByTestId('output-Count')).toHaveTextContent('2');

        const labelInput = screen.getByLabelText('Label');
        fireEvent.change(labelInput, { target: { value: 'Renamed Label' } });

        const node1 = graph.getNodeAttribute('misc_node_1', MiscNodeType.Master)!;
        const node2 = graph.getNodeAttribute('misc_node_2', MiscNodeType.Master)!;
        expect(node1.label).toBe('Renamed Label');
        expect(node2.label).toBe('Renamed Label');
        expect(node1.components[0].value).toEqual(redTheme);
        expect(node2.components[0].value).toEqual(blueTheme);
        expect(node2.transform.rotate).toBe(45);
    });

    it('allows replacing unconfigured master nodes and requires confirmation before deleting', async () => {
        const graph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();
        graph.addNode('misc_node_unconfigured', {
            x: 0,
            y: 0,
            zIndex: 0,
            visible: true,
            type: MiscNodeType.Master,
            [MiscNodeType.Master]: {
                randomId: undefined,
                label: undefined,
                transform: defaultMasterTransform,
                nodeType: 'MiscNode',
                svgs: [],
                components: [],
            },
        });
        window.graph = graph;

        const store = createStore();
        const { MasterManager } = await import('./master-manager');
        render(<MasterManager isOpen={true} onClose={vi.fn()} />, { store });

        // Open import for unconfigured row
        fireEvent.click(screen.getByLabelText('Upload'));
        expect(screen.getByTestId('manager-master-import')).toBeInTheDocument();

        fireEvent.click(screen.getByText('trigger-mock-import'));
        expect(graph.getNodeAttribute('misc_node_unconfigured', MiscNodeType.Master)!.randomId).toBe('new_id');

        // Delete opens confirmation dialog first
        fireEvent.click(screen.getByLabelText('Delete'));
        expect(screen.getByTestId('delete-dialog')).toBeInTheDocument();
        expect(graph.hasNode('misc_node_unconfigured')).toBe(true);

        const deleteButtons = screen.getAllByRole('button', { name: 'Delete' });
        fireEvent.click(deleteButtons[deleteButtons.length - 1]);
        expect(graph.hasNode('misc_node_unconfigured')).toBe(false);
    });
});
